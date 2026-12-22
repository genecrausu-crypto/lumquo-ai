import type { ChatStatus } from "ai";

export function canSendMessage(loading: boolean, status: ChatStatus, inFlight: boolean) {
  return !loading && !inFlight && status !== "submitted" && status !== "streaming";
}

export type ChatStreamEvent = { type: string; delta?: string; message?: string; messageId?: string };

export function parseChatChunk(buffer: string, done: boolean) {
  const blocks = buffer.split(/\r?\n\r?\n/);
  const remainder = blocks.pop() ?? "";
  if (done && remainder.trim()) blocks.push(remainder);
  const events: ChatStreamEvent[] = [];
  for (const block of blocks) {
    const data = block
      .split(/\r?\n/)
      .filter((line) => line.startsWith("data:"))
      .map((line) => line.slice(5).trim())
      .join("\n");
    if (!data || data === "[DONE]") continue;
    const value: unknown = JSON.parse(data);
    if (
      typeof value !== "object" ||
      value === null ||
      !("type" in value) ||
      typeof value.type !== "string"
    )
      continue;
    events.push({
      type: value.type,
      ...("messageId" in value && typeof value.messageId === "string" ? { messageId: value.messageId } : {}),
      ...("delta" in value && typeof value.delta === "string" ? { delta: value.delta } : {}),
      ...("message" in value && typeof value.message === "string"
        ? { message: value.message }
        : {}),
    });
  }
  return { events, remainder: done ? "" : remainder };
}
