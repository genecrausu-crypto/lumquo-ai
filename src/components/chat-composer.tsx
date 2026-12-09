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
}: {
  status: ChatStatus;
  onSend: (text: string) => Promise<void>;
  onStop: () => void;
  centered?: boolean;
}) {
  const [input, setInput] = useState("");
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  useEffect(() => {
    if (status === "ready" || status === "error") textareaRef.current?.focus();
  }, [status]);

  return (
    <div className={cn("mx-auto w-full max-w-3xl", centered && "mt-8")}>
      <PromptInput
        className="rounded-2xl border-border bg-card shadow-[0_12px_40px_-18px_color-mix(in_oklab,var(--foreground)_28%,transparent)]"
        onSubmit={({ text }) => {
          if (!text.trim() || status === "submitted" || status === "streaming") return;
          setInput("");
          void onSend(text.trim());
        }}
      >
        <PromptInputTextarea
          ref={textareaRef}
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder="Ask Vela anything…"
          className="min-h-14 px-5 py-4 text-base placeholder:text-muted-foreground/70"
        />
        <PromptInputFooter className="px-3 pb-3">
          <p className="hidden pl-2 text-xs text-muted-foreground sm:block">
            Vela can make mistakes. Check important details.
          </p>
          <PromptInputSubmit
            status={status}
            onStop={onStop}
            disabled={!input.trim() && status !== "submitted" && status !== "streaming"}
            className="ml-auto size-9 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
          />
        </PromptInputFooter>
      </PromptInput>
    </div>
  );
}
