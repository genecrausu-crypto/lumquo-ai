import { describe, expect, it } from "vitest";
import { canSendMessage, parseChatChunk } from "@/lib/chat-stream";

describe("chat sending and replies", () => {
  it("preserves the saved photo message id for preview and download", () => {
    expect(parseChatChunk('data: {"type":"lumquo.photo","messageId":"saved-photo"}\n\n', true).events)
      .toEqual([{ type: "lumquo.photo", messageId: "saved-photo" }]);
  });
  it("does not allow sending while history is still loading", () => {
    expect(canSendMessage(true, "ready", false)).toBe(false);
    expect(canSendMessage(false, "ready", false)).toBe(true);
  });
  it("prevents duplicate sends while an answer is in progress", () => {
    expect(canSendMessage(false, "submitted", false)).toBe(false);
    expect(canSendMessage(false, "streaming", false)).toBe(false);
    expect(canSendMessage(false, "ready", true)).toBe(false);
  });
  it("allows another attempt after an error", () => {
    expect(canSendMessage(false, "error", false)).toBe(true);
  });
  it("preserves an event split across network chunks", () => {
    const first = parseChatChunk('data: {"type":"response.output_text.delta","delta":"hel', false);
    expect(first.events).toEqual([]);
    const next = parseChatChunk(first.remainder + 'lo"}\n\n', false);
    expect(next.events).toEqual([{ type: "response.output_text.delta", delta: "hello" }]);
    expect(next.remainder).toBe("");
  });
  it("recognizes the final saved event without a trailing separator", () => {
    expect(parseChatChunk('data: {"type":"vela.completed"}', true).events).toEqual([
      { type: "vela.completed" },
    ]);
  });
  it("passes reply failures through and handles CRLF", () => {
    expect(
      parseChatChunk('data: {"type":"vela.error","message":"Please try again."}\r\n\r\n', false)
        .events,
    ).toEqual([{ type: "vela.error", message: "Please try again." }]);
  });
});
