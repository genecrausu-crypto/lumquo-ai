import { Buffer } from "node:buffer";

const OPENROUTER_BASE_URL = "https://openrouter.ai/api/v1";

export type OpenRouterRole = "system" | "user" | "assistant";
export type OpenRouterContentPart =
  | { type: "text"; text: string }
  | { type: "image_url"; image_url: { url: string; detail?: "auto" | "low" | "high" } }
  | { type: "video_url"; video_url: { url: string } };

export type OpenRouterMessage = {
  role: OpenRouterRole;
  content: string | OpenRouterContentPart[];
};

export type OpenRouterErrorCode =
  | "rate_limited"
  | "payment_required"
  | "cancelled"
  | "configuration"
  | "provider_error";

export class OpenRouterError extends Error {
  constructor(
    message: string,
    readonly code: OpenRouterErrorCode,
    readonly status?: number,
  ) {
    super(message);
    this.name = "OpenRouterError";
  }
}

function requiredEnv(name: string) {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new OpenRouterError(
      `Missing server configuration: ${name}`,
      "configuration",
    );
  }
  return value;
}

function requestHeaders() {
  return {
    Authorization: `Bearer ${requiredEnv("OPENROUTER_API_KEY")}`,
    "Content-Type": "application/json",
    "X-OpenRouter-Title": "Lumquo AI",
  };
}

async function errorFromResponse(response: Response) {
  let message = `OpenRouter request failed (HTTP ${response.status}).`;
  let keyLimitReached = false;
  try {
    const body: unknown = await response.json();
    if (
      typeof body === "object" &&
      body !== null &&
      "error" in body &&
      typeof body.error === "object" &&
      body.error !== null
    ) {
      if ("message" in body.error && typeof body.error.message === "string")
        message = body.error.message;
      if (
        "metadata" in body.error &&
        typeof body.error.metadata === "object" &&
        body.error.metadata !== null &&
        "limit_source" in body.error.metadata &&
        body.error.metadata.limit_source === "openrouter_key_limit"
      ) keyLimitReached = true;
    }
  } catch {
    // Keep the safe status-based message when the provider response is not JSON.
  }
  const code: OpenRouterErrorCode =
    response.status === 429
      ? "rate_limited"
      : response.status === 402 || keyLimitReached
        ? "payment_required"
        : "provider_error";
  return new OpenRouterError(message, code, response.status);
}

function textFromDelta(value: unknown): string {
  if (typeof value === "string") return value;
  if (!Array.isArray(value)) return "";
  return value.flatMap((part) => {
    if (
      typeof part === "object" &&
      part !== null &&
      "type" in part &&
      part.type === "text" &&
      "text" in part &&
      typeof part.text === "string"
    ) return [part.text];
    return [];
  }).join("");
}

/** Streams normalized text deltas from OpenRouter's OpenAI-compatible Chat Completions API. */
export async function* streamOpenRouterChat(input: {
  model: string;
  messages: OpenRouterMessage[];
  maxOutputTokens: number;
  reasoningEffort: "low" | "medium" | "high";
  signal: AbortSignal;
  onUsage?: (usage: { inputTokens: number; outputTokens: number }) => void;
}): AsyncGenerator<string> {
  let response: Response;
  try {
    response = await fetch(`${OPENROUTER_BASE_URL}/chat/completions`, {
      method: "POST",
      headers: requestHeaders(),
      ...(input.signal ? { signal: input.signal } : {}),
      body: JSON.stringify({
        model: input.model,
        messages: input.messages,
        stream: true,
        max_tokens: input.maxOutputTokens,
        reasoning: { effort: input.reasoningEffort },
        stream_options: { include_usage: true },
      }),
    });
  } catch (error) {
    if (input.signal.aborted)
      throw new OpenRouterError("Generation stopped.", "cancelled");
    throw error;
  }
  if (!response.ok) throw await errorFromResponse(response);
  if (!response.body) {
    throw new OpenRouterError("OpenRouter returned an empty stream.", "provider_error");
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    while (true) {
      const { value, done } = await reader.read();
      buffer += decoder.decode(value, { stream: !done });
      const blocks = buffer.split(/\r?\n\r?\n/);
      buffer = blocks.pop() ?? "";
      if (done && buffer.trim()) blocks.push(buffer);
      for (const block of blocks) {
        const data = block
          .split(/\r?\n/)
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim())
          .join("\n");
        if (!data || data === "[DONE]") continue;
        let event: unknown;
        try {
          event = JSON.parse(data);
        } catch {
          continue;
        }
        if (typeof event !== "object" || event === null) continue;
        if ("usage" in event && typeof event.usage === "object" && event.usage !== null) {
          const usage = event.usage;
          const promptTokens = "prompt_tokens" in usage ? usage.prompt_tokens : undefined;
          const completionTokens = "completion_tokens" in usage ? usage.completion_tokens : undefined;
          if (
            typeof promptTokens === "number" &&
            Number.isSafeInteger(promptTokens) &&
            promptTokens >= 0 &&
            typeof completionTokens === "number" &&
            Number.isSafeInteger(completionTokens) &&
            completionTokens >= 0
          ) input.onUsage?.({ inputTokens: promptTokens, outputTokens: completionTokens });
        }
        if ("error" in event) {
          const detail = event.error;
          const message =
            typeof detail === "object" &&
            detail !== null &&
            "message" in detail &&
            typeof detail.message === "string"
              ? detail.message
              : "OpenRouter reported a streaming error.";
          throw new OpenRouterError(message, "provider_error");
        }
        if (!("choices" in event) || !Array.isArray(event.choices)) continue;
        const choice = event.choices[0];
        if (typeof choice !== "object" || choice === null || !("delta" in choice)) continue;
        const delta = choice.delta;
        if (typeof delta !== "object" || delta === null || !("content" in delta)) continue;
        const text = textFromDelta(delta.content);
        if (text) yield text;
      }
      if (done) break;
    }
  } catch (error) {
    if (input.signal.aborted) {
      throw new OpenRouterError("Generation stopped.", "cancelled");
    }
    throw error;
  } finally {
    reader.releaseLock();
  }
}

/** Sends a private reference image to the dedicated OpenRouter Image API and returns PNG bytes. */
export async function editImageWithOpenRouter(input: {
  image: Blob;
  prompt: string;
  signal?: AbortSignal;
}): Promise<Uint8Array> {
  const model = requiredEnv("OPENROUTER_IMAGE_MODEL");
  const mimeType = input.image.type || "image/png";
  if (!mimeType.startsWith("image/")) {
    throw new OpenRouterError("The uploaded file is not a supported image.", "provider_error");
  }
  const sourceBytes = new Uint8Array(await input.image.arrayBuffer());
  const reference = `data:${mimeType};base64,${Buffer.from(sourceBytes).toString("base64")}`;
  let response: Response;
  try {
    response = await fetch(`${OPENROUTER_BASE_URL}/images`, {
      method: "POST",
      headers: requestHeaders(),
      ...(input.signal ? { signal: input.signal } : {}),
      body: JSON.stringify({
        model,
        prompt: input.prompt,
        input_references: [{ type: "image_url", image_url: { url: reference } }],
        output_format: "png",
        response_format: "b64_json",
        n: 1,
      }),
    });
  } catch (error) {
    if (input.signal?.aborted)
      throw new OpenRouterError("Generation stopped.", "cancelled");
    throw error;
  }
  if (!response.ok) throw await errorFromResponse(response);
  const result: unknown = await response.json();
  if (
    typeof result !== "object" ||
    result === null ||
    !("data" in result) ||
    !Array.isArray(result.data)
  ) {
    throw new OpenRouterError("OpenRouter returned no edited image.", "provider_error");
  }
  const image = result.data[0];
  if (
    typeof image !== "object" ||
    image === null ||
    !("b64_json" in image) ||
    typeof image.b64_json !== "string"
  ) {
    throw new OpenRouterError("OpenRouter returned no edited image bytes.", "provider_error");
  }
  const maxOutputBytes = 20 * 1024 * 1024;
  // Bound the encoded response before decoding so an unexpected provider payload
  // cannot cause an unbounded allocation.
  if (image.b64_json.length > Math.ceil(maxOutputBytes / 3) * 4) {
    throw new OpenRouterError("The edited photo is empty or too large to save.", "provider_error");
  }
  const bytes = Buffer.from(image.b64_json, "base64");
  if (!bytes.length || bytes.length > maxOutputBytes) {
    throw new OpenRouterError("The edited photo is empty or too large to save.", "provider_error");
  }
  // The storage path and UI identify edited results as PNG, so fail closed if
  // the provider does not actually return the requested PNG format.
  const pngSignature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (!pngSignature.every((byte, index) => bytes[index] === byte)) {
    throw new OpenRouterError("The edited photo was not returned as a valid PNG image.", "provider_error");
  }
  return new Uint8Array(bytes);
}


/** Generates one original PNG using the configured OpenRouter image model. */
export async function generateImageWithOpenRouter(input: {
  prompt: string;
  signal?: AbortSignal;
}): Promise<Uint8Array> {
  const model = requiredEnv("OPENROUTER_IMAGE_MODEL");
  let response: Response;
  try {
    response = await fetch(`${OPENROUTER_BASE_URL}/images`, {
      method: "POST",
      headers: requestHeaders(),
      ...(input.signal ? { signal: input.signal } : {}),
      body: JSON.stringify({
        model,
        prompt: input.prompt,
        output_format: "png",
        response_format: "b64_json",
        n: 1,
      }),
    });
  } catch (error) {
    if (input.signal?.aborted)
      throw new OpenRouterError("Generation stopped.", "cancelled");
    throw error;
  }
  if (!response.ok) throw await errorFromResponse(response);
  const result: unknown = await response.json();
  if (
    typeof result !== "object" ||
    result === null ||
    !("data" in result) ||
    !Array.isArray(result.data)
  ) {
    throw new OpenRouterError("OpenRouter returned no generated image.", "provider_error");
  }
  const image = result.data[0];
  if (
    typeof image !== "object" ||
    image === null ||
    !("b64_json" in image) ||
    typeof image.b64_json !== "string"
  ) {
    throw new OpenRouterError("OpenRouter returned no generated image bytes.", "provider_error");
  }
  const bytes = Buffer.from(image.b64_json, "base64");
  if (!bytes.length || bytes.length > 20 * 1024 * 1024)
    throw new OpenRouterError("The generated image is empty or too large to save.", "provider_error");
  return new Uint8Array(bytes);
}


/** Generates one JPEG with Cloudflare Workers AI FLUX.1 schnell. */
export async function generateImageWithCloudflare(input: {
  prompt: string;
  signal?: AbortSignal;
}): Promise<Uint8Array> {
  const accountId = requiredEnv("CLOUDFLARE_ACCOUNT_ID");
  const token = requiredEnv("CLOUDFLARE_API_TOKEN");
  let response: Response;
  try {
    response = await fetch(
      `https://api.cloudflare.com/client/v4/accounts/${encodeURIComponent(accountId)}/ai/run/@cf/black-forest-labs/flux-1-schnell`,
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        ...(input.signal ? { signal: input.signal } : {}),
        body: JSON.stringify({ prompt: input.prompt, steps: 4 }),
      },
    );
  } catch (error) {
    if (input.signal?.aborted)
      throw new OpenRouterError("Generation stopped.", "cancelled");
    throw error;
  }

  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new OpenRouterError("Cloudflare returned an unreadable image response.", "provider_error", response.status);
  }
  if (!response.ok) {
    let message = `Cloudflare Workers AI request failed (HTTP ${response.status}).`;
    if (typeof result === "object" && result !== null && "errors" in result && Array.isArray(result.errors)) {
      const first = result.errors[0];
      if (typeof first === "object" && first !== null && "message" in first && typeof first.message === "string")
        message = first.message;
    }
    const code = response.status === 429 ? "rate_limited" : "provider_error";
    throw new OpenRouterError(message, code, response.status);
  }

  if (
    typeof result !== "object" ||
    result === null ||
    !("result" in result) ||
    typeof result.result !== "object" ||
    result.result === null ||
    !("image" in result.result) ||
    typeof result.result.image !== "string"
  ) {
    throw new OpenRouterError("Cloudflare returned no generated image.", "provider_error");
  }
  const bytes = Buffer.from(result.result.image, "base64");
  if (!bytes.length || bytes.length > 20 * 1024 * 1024)
    throw new OpenRouterError("The generated image is empty or too large to save.", "provider_error");
  return new Uint8Array(bytes);
}
