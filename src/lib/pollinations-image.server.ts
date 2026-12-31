import { buildPollinationsClassicImageUrl } from "@/lib/creative-provider-adapters";

export type PollinationsImageErrorCode = "rate_limited" | "provider_error";

export class PollinationsImageError extends Error {
  constructor(
    message: string,
    readonly code: PollinationsImageErrorCode,
    readonly status?: number,
  ) {
    super(message);
    this.name = "PollinationsImageError";
  }
}

const MAX_IMAGE_BYTES = 20 * 1024 * 1024;

/** Calls only Pollinations Classic's anonymous image endpoint. */
export async function generatePollinationsClassicImage(input: {
  prompt: string;
  seed: number;
  signal?: AbortSignal;
  fetcher?: typeof fetch;
}): Promise<Uint8Array> {
  const url = buildPollinationsClassicImageUrl(input.prompt, input.seed);
  if (!url) {
    throw new PollinationsImageError("Use an image prompt of 1,000 characters or fewer.", "provider_error");
  }

  let response: Response;
  try {
    response = await (input.fetcher ?? fetch)(url, {
      method: "GET",
      headers: { Accept: "image/jpeg" },
      ...(input.signal ? { signal: input.signal } : {}),
    });
  } catch {
    if (input.signal?.aborted) {
      throw new PollinationsImageError("Image generation was stopped.", "provider_error");
    }
    throw new PollinationsImageError(
      "Pollinations Classic is temporarily unavailable. No paid fallback was used.",
      "provider_error",
    );
  }

  if (response.status === 402 || response.status === 429) {
    const retryAfter = Number(response.headers.get("retry-after"));
    const wait = Number.isFinite(retryAfter) && retryAfter > 0 ? Math.ceil(retryAfter) : 45;
    throw new PollinationsImageError(
      `Pollinations Classic allows one free image every 45 seconds per IP. Please wait about ${wait} seconds and try again.`,
      "rate_limited",
      response.status,
    );
  }
  if (!response.ok) {
    throw new PollinationsImageError(
      `Pollinations Classic could not generate this image (HTTP ${response.status}). No paid fallback was used.`,
      "provider_error",
      response.status,
    );
  }

  const contentType = response.headers.get("content-type")?.split(";")[0]?.trim().toLowerCase();
  if (contentType !== "image/jpeg") {
    throw new PollinationsImageError(
      "Pollinations Classic returned an unexpected file type. No image was saved.",
      "provider_error",
      response.status,
    );
  }
  const declaredLength = Number(response.headers.get("content-length"));
  if (Number.isFinite(declaredLength) && declaredLength > MAX_IMAGE_BYTES) {
    throw new PollinationsImageError("The generated image is too large to save.", "provider_error");
  }
  if (!response.body) {
    throw new PollinationsImageError("Pollinations Classic returned an empty image.", "provider_error");
  }

  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      total += value.byteLength;
      if (total > MAX_IMAGE_BYTES) {
        await reader.cancel();
        throw new PollinationsImageError("The generated image is too large to save.", "provider_error");
      }
      chunks.push(value);
    }
  } catch (error) {
    if (error instanceof PollinationsImageError) throw error;
    throw new PollinationsImageError("The generated image could not be downloaded completely.", "provider_error");
  } finally {
    reader.releaseLock();
  }

  const bytes = new Uint8Array(total);
  let offset = 0;
  for (const chunk of chunks) {
    bytes.set(chunk, offset);
    offset += chunk.byteLength;
  }
  if (bytes.length < 3 || bytes[0] !== 0xff || bytes[1] !== 0xd8 || bytes[2] !== 0xff) {
    throw new PollinationsImageError(
      "Pollinations Classic did not return a valid JPEG image. No image was saved.",
      "provider_error",
    );
  }
  return bytes;
}
