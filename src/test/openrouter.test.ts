import { afterEach, describe, expect, it, vi } from "vitest";
import { OpenRouterError, streamOpenRouterChat } from "@/lib/openrouter.server";

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env["OPENROUTER_API_KEY"];
});

function streamResponse(...events: string[]) {
  return new Response(
    new ReadableStream<Uint8Array>({
      start(controller) {
        for (const event of events)
          controller.enqueue(new TextEncoder().encode(event));
        controller.close();
      },
    }),
    { status: 200, headers: { "Content-Type": "text/event-stream" } },
  );
}

describe("OpenRouter chat adapter", () => {
  it("streams text deltas and ignores the final sentinel", async () => {
    process.env["OPENROUTER_API_KEY"] = "test-key";
    const fetchMock = vi.fn().mockResolvedValue(
      streamResponse(
        'data: {"choices":[{"delta":{"content":"Hello"}}]}\n\n',
        'data: {"choices":[{"delta":{"content":" there"}}]}\n\n',
        "data: [DONE]\n\n",
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const output: string[] = [];
    for await (const delta of streamOpenRouterChat({
      model: "test/model",
      messages: [{ role: "user", content: "Hi" }],
      maxOutputTokens: 100,
      reasoningEffort: "low",
      signal: new AbortController().signal,
    })) output.push(delta);

    expect(output.join("")).toBe("Hello there");
    expect(fetchMock).toHaveBeenCalledOnce();
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "https://openrouter.ai/api/v1/chat/completions",
    );
    const request = JSON.parse(fetchMock.mock.calls[0]?.[1]?.body as string);
    expect(request.model).toBe("test/model");
    expect(request.stream).toBe(true);
    expect(request.messages).toEqual([{ role: "user", content: "Hi" }]);
  });

  it("returns a safe configuration error when the API key is missing", async () => {
    const iterator = streamOpenRouterChat({
      model: "test/model",
      messages: [{ role: "user", content: "Hi" }],
      maxOutputTokens: 100,
      reasoningEffort: "low",
      signal: new AbortController().signal,
    });
    await expect(iterator.next()).rejects.toMatchObject({
      name: "OpenRouterError",
      code: "configuration",
    });
  });

  it("classifies rate limits without exposing provider messages to users", async () => {
    process.env["OPENROUTER_API_KEY"] = "test-key";
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        Response.json({ error: { message: "Too many requests" } }, { status: 429 }),
      ),
    );

    const iterator = streamOpenRouterChat({
      model: "test/model",
      messages: [{ role: "user", content: "Hi" }],
      maxOutputTokens: 100,
      reasoningEffort: "low",
      signal: new AbortController().signal,
    });
    await expect(iterator.next()).rejects.toMatchObject({
      name: "OpenRouterError",
      code: "rate_limited",
      status: 429,
    } satisfies Partial<OpenRouterError>);
  });
});
