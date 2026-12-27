import { createFileRoute, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { listThreads } from "@/lib/chat-history";
import { LumquoMark } from "@/components/lumquo-logo";

export const Route = createFileRoute("/_authenticated/chat/")({
  head: () => ({
    meta: [
      { title: "Your conversations — Lumquo AI" },
      { name: "description", content: "Start a new thoughtful conversation with Lumquo." },
      { property: "og:title", content: "Your Lumquo conversations" },
      { property: "og:description", content: "Pick up a recent thought or begin something new." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: ChatIndex,
});

function ChatIndex() {
  const navigate = useNavigate();
  useEffect(() => {
    let active = true;
    void listThreads().then((threads) => {
      if (!active) return;
      const threadId = threads[0]?.id ?? crypto.randomUUID();
      void navigate({ to: "/chat/$threadId", params: { threadId }, search: { projectId: undefined }, replace: true });
    });
    return () => {
      active = false;
    };
  }, [navigate]);

  return (
    <main className="flex min-h-screen items-center justify-center bg-background">
      <div className="flex items-center gap-3 text-muted-foreground">
        <LumquoMark className="size-7 animate-pulse text-primary" />
        <span className="text-sm">Opening your conversations…</span>
      </div>
    </main>
  );
}
