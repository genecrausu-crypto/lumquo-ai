import { useEffect, useRef, useState } from "react";
import type { ChatStatus } from "ai";
import {
  PromptInput,
  PromptInputFooter,
  PromptInputSubmit,
  PromptInputTextarea,
} from "@/components/ai-elements/prompt-input";
import { cn } from "@/lib/utils";

export function ChatComposer({
  status,
  onSend,
  onStop,
  centered = false,
  disabled = false,
}: {
  status: ChatStatus;
  onSend: (text: string) => Promise<void>;
  onStop: () => void;
  centered?: boolean;
  disabled?: boolean;
}) {
  const [input, setInput] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (status === "ready" || status === "error") textareaRef.current?.focus();
  }, [status]);

  return (
    <div className={cn("mx-auto w-full max-w-3xl", centered && "mt-8")}>
      <PromptInput
        className="rounded-3xl border-border bg-card shadow-xl"
        onSubmit={({ text }) => {
          if (disabled || !text.trim() || status === "submitted" || status === "streaming") return;
          setInput("");
          void onSend(text.trim());
        }}
      >
        <PromptInputTextarea
          ref={textareaRef}
          disabled={disabled}
          aria-label="Message Lumquo"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Ask anything. Make something. Think out loud."
          className="min-h-20 px-5 py-5 text-base placeholder:text-muted-foreground/70"
        />
        <PromptInputFooter className="px-3 pb-3">
          <p className="hidden pl-2 text-xs text-muted-foreground sm:block">
            A little clarity. A lot of possibility.
          </p>
          <PromptInputSubmit
            status={status}
            onStop={onStop}
            disabled={
              disabled || (!input.trim() && status !== "submitted" && status !== "streaming")
            }
            className="ml-auto size-9 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
          />
        </PromptInputFooter>
      </PromptInput>
    </div>
  );
}
