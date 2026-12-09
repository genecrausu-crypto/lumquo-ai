import { useCallback, useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import type { User } from "@supabase/supabase-js";
import type { ChatStatus, UIMessage } from "ai";
import { Menu, ArrowUpRight, Lightbulb, PenLine, Compass, Code2 } from "lucide-react";
import {
  Conversation,
  ConversationContent,
  ConversationEmptyState,
  ConversationScrollButton,
} from "@/components/ai-elements/conversation";
import { Message, MessageContent, MessageResponse } from "@/components/ai-elements/message";
import { Shimmer } from "@/components/ai-elements/shimmer";
import { Button } from "@/components/ui/button";
import { ThreadSidebar } from "@/components/thread-sidebar";
import { UpgradeDialog } from "@/components/upgrade-dialog";
import { ChatComposer } from "@/components/chat-composer";
import { VelaMark } from "@/components/vela-logo";
import {
  ensureThread,
  getAccountPlan,
  listThreads,
  loadThreadMessages,
  requireUser,
  type ChatThread,
} from "@/lib/chat-history";
import { supabase } from "@/integrations/supabase/client";
import { getPlanConfig, type PlanId } from "@/lib/plans";
import { ProfileDialog } from "@/components/profile-dialog";
import { getProfile, type Profile } from "@/lib/profiles";
import { refreshSubscription } from "@/lib/billing.functions";

const suggestions = [
  {
    icon: Lightbulb,
    label: "Untangle an idea",
    prompt: "Help me untangle an idea I keep circling around: ",
  },
  {
    icon: PenLine,
    label: "Write something honest",
    prompt: "Help me write a thoughtful note about ",
  },
  {
    icon: Compass,
    label: "Make a decision",
    prompt: "Help me think through a decision. The choice is between ",
  },
  {
    icon: Code2,
    label: "Build a small project",
    prompt: "Help me plan and build a small project: ",
  },
];

export function ChatWorkspace({ threadId }: { threadId: string }) {
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [plan, setPlan] = useState<PlanId>("standard");
  const [status, setStatus] = useState<ChatStatus>("ready");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const verifySubscription = useServerFn(refreshSubscription);

  const reloadThreads = useCallback(async () => {
    setThreads(await listThreads());
  }, []);

  useEffect(() => {
    void requireUser()
      .then(setUser)
      .catch((reason: unknown) =>
        setError(reason instanceof Error ? reason.message : "Please sign in again."),
      );
    void getProfile()
      .then(setProfile)
      .catch(() => setProfile(null));
    void reloadThreads().catch(() => setError("Your conversation list could not be loaded."));
    void getAccountPlan()
      .then(setPlan)
      .catch(() => setPlan("standard"));
    const verify = () =>
      void verifySubscription()
        .then((snapshot) => setPlan(snapshot.plan))
        .catch(() => undefined);
    verify();
    const interval = window.setInterval(verify, 60_000);
    return () => window.clearInterval(interval);
  }, [reloadThreads, verifySubscription]);

  useEffect(() => {
    let active = true;
    setMessages([]);
    setError(null);
    setLoading(true);
    void loadThreadMessages(threadId)
      .then((saved) => {
        if (active) setMessages(saved);
      })
      .catch((reason: unknown) => {
        if (active)
          setError(
            reason instanceof Error ? reason.message : "This conversation could not be loaded.",
          );
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
      abortRef.current?.abort();
    };
  }, [threadId]);

  function updateAssistantText(id: string, delta: string) {
    setMessages((current) =>
      current.map((message) => {
        if (message.id !== id) return message;
        const parts = message.parts.map((part) =>
          part.type === "text" ? { ...part, text: part.text + delta } : part,
        );
        return { ...message, parts };
      }),
    );
  }

  async function sendMessage(text: string) {
    if (status === "submitted" || status === "streaming") return;
    const localUserId = crypto.randomUUID();
    const localAssistantId = crypto.randomUUID();
    const optimistic: UIMessage[] = [
      { id: localUserId, role: "user", parts: [{ type: "text", text }] },
      { id: localAssistantId, role: "assistant", parts: [{ type: "text", text: "" }] },
    ];
    setMessages((current) => [...current, ...optimistic]);
    setStatus("submitted");
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await ensureThread(threadId, text);
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Please sign in again.");
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ threadId, text }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
          code?: string;
        } | null;
        if (body?.code === "daily_limit") setUpgradeOpen(true);
        throw new Error(body?.error ?? "Vela couldn’t start a reply. Please try again.");
      }
      if (!response.body) throw new Error("The reply stream was unavailable.");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let streamError: string | null = null;
      let completed = false;

      const handleEvent = (event: { type?: string; delta?: unknown; message?: string }) => {
        if (event.type === "response.output_text.delta" && typeof event.delta === "string") {
          setStatus("streaming");
          updateAssistantText(localAssistantId, event.delta);
        } else if (event.type === "vela.error") {
          streamError = event.message ?? "Vela couldn’t finish this answer.";
        } else if (event.type === "vela.completed") {
          completed = true;
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
        const events = buffer.split(/\r?\n\r?\n/);
        buffer = done ? "" : (events.pop() ?? "");
        for (const block of done && buffer ? [...events, buffer] : events) {
          const data = block
            .split(/\r?\n/)
            .filter((line) => line.startsWith("data:"))
            .map((line) => line.slice(5).trim())
            .join("\n");
          if (data)
            handleEvent(JSON.parse(data) as { type?: string; delta?: unknown; message?: string });
        }
        if (done) break;
      }

      if (streamError) throw new Error(streamError);
      if (!completed)
        throw new Error("The answer ended before it could be saved. Please try again.");
      const [saved] = await Promise.all([
        loadThreadMessages(threadId),
        reloadThreads(),
        getAccountPlan().then(setPlan),
      ]);
      setMessages(saved);
      setStatus("ready");
    } catch (reason: unknown) {
      if (controller.signal.aborted) {
        setStatus("ready");
      } else {
        setError(reason instanceof Error ? reason.message : "Vela couldn’t finish this answer.");
        setStatus("error");
      }
      await reloadThreads().catch(() => undefined);
    } finally {
      abortRef.current = null;
    }
  }

  const activeTitle = threads.find((thread) => thread.id === threadId)?.title ?? "New conversation";
  const planConfig = getPlanConfig(plan);
  const sidebar = (close?: () => void) => (
    <ThreadSidebar
      threads={threads}
      activeThreadId={threadId}
      plan={plan}
      user={user}
      profile={profile}
      {...(close ? { onClose: close } : {})}
      onThreadsChange={reloadThreads}
      onUpgrade={() => setUpgradeOpen(true)}
      onProfile={() => setProfileOpen(true)}
    />
  );

  return (
    <main className="flex h-dvh overflow-hidden bg-background">
      <aside className="hidden w-72 shrink-0 md:block">{sidebar()}</aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            aria-label="Close conversation list"
            className="absolute inset-0 bg-foreground/35"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative h-full w-[86%] max-w-80 shadow-2xl">
            {sidebar(() => setMobileOpen(false))}
          </aside>
        </div>
      )}
      <section className="flex min-w-0 flex-1 flex-col">
        <header className="flex h-16 shrink-0 items-center gap-3 border-b border-border/70 bg-background/90 px-4 backdrop-blur sm:px-6">
          <Button
            variant="ghost"
            size="icon"
            aria-label="Open conversation list"
            className="md:hidden"
            onClick={() => setMobileOpen(true)}
          >
            <Menu />
          </Button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-sm font-semibold">{activeTitle}</h1>
            <p className="mt-0.5 text-[11px] text-muted-foreground">
              {planConfig.name} · {planConfig.dailyMessageLimit} messages/day
            </p>
          </div>
          {plan === "standard" && (
            <Button
              variant="outline"
              size="sm"
              className="rounded-full"
              onClick={() => setUpgradeOpen(true)}
            >
              <span className="hidden sm:inline">Upgrade to</span> Premium{" "}
              <ArrowUpRight className="size-3.5" />
            </Button>
          )}
        </header>

        <Conversation className="min-h-0 flex-1">
          {messages.length === 0 && !loading ? (
            <ConversationEmptyState className="mx-auto w-full max-w-4xl px-5 py-10">
              <div className="flex flex-col items-center">
                <VelaMark className="mb-6 size-12 text-primary" />
                <p className="mb-2 text-xs font-semibold uppercase tracking-[0.2em] text-primary">
                  Good to see you
                </p>
                <h2 className="font-display text-5xl tracking-[-0.035em] sm:text-6xl">
                  Where shall we begin?
                </h2>
                <p className="mt-4 max-w-md text-center text-sm leading-6 text-muted-foreground">
                  Bring a question, a half-formed thought, or something you’re ready to make.
                </p>
                <ChatComposer
                  status={status}
                  onSend={sendMessage}
                  onStop={() => abortRef.current?.abort()}
                  centered
                />
                <div className="mt-7 grid w-full max-w-2xl grid-cols-2 gap-2.5 lg:grid-cols-4">
                  {suggestions.map(({ icon: Icon, label, prompt }) => (
                    <button
                      key={label}
                      type="button"
                      onClick={() => void sendMessage(prompt)}
                      className="rounded-xl border border-border bg-card p-3.5 text-left transition-colors hover:border-primary/35 hover:bg-secondary/55"
                    >
                      <Icon className="mb-3 size-4 text-primary" />
                      <span className="text-xs font-medium leading-5">{label}</span>
                    </button>
                  ))}
                </div>
              </div>
            </ConversationEmptyState>
          ) : (
            <ConversationContent className="mx-auto w-full max-w-3xl gap-7 px-5 py-8 sm:px-6">
              {messages.map((message) => {
                const text = message.parts
                  .filter((part) => part.type === "text")
                  .map((part) => part.text)
                  .join("");
                if (message.role === "assistant" && !text && message === messages.at(-1))
                  return null;
                return (
                  <Message
                    key={message.id}
                    from={message.role}
                    className={message.role === "assistant" ? "max-w-full" : "max-w-[88%]"}
                  >
                    {message.role === "assistant" && (
                      <div className="mb-1 flex items-center gap-2 text-xs font-semibold text-primary">
                        <VelaMark className="size-5" /> Vela
                      </div>
                    )}
                    <MessageContent
                      className={
                        message.role === "user"
                          ? "rounded-2xl group-[.is-user]:bg-chat-user group-[.is-user]:px-4 group-[.is-user]:py-3 group-[.is-user]:text-chat-user-foreground"
                          : "w-full text-[15px] leading-7"
                      }
                    >
                      {message.parts.map((part, index) =>
                        part.type === "text" ? (
                          <MessageResponse key={`${message.id}-${index}`}>
                            {part.text}
                          </MessageResponse>
                        ) : null,
                      )}
                    </MessageContent>
                  </Message>
                );
              })}
              {status === "submitted" && (
                <div className="flex items-center gap-2 text-sm text-primary">
                  <VelaMark className="size-5" />
                  <Shimmer>Thinking with Vela…</Shimmer>
                </div>
              )}
              {error && (
                <div
                  role="alert"
                  className="rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm leading-6 text-destructive"
                >
                  {error}
                </div>
              )}
              {loading && <Shimmer className="text-sm">Opening your conversation…</Shimmer>}
            </ConversationContent>
          )}
          <ConversationScrollButton />
        </Conversation>

        {(messages.length > 0 || loading) && (
          <div className="shrink-0 bg-background px-4 pb-4 pt-2 sm:px-6 sm:pb-6">
            <ChatComposer
              key={threadId}
              status={status}
              onSend={sendMessage}
              onStop={() => abortRef.current?.abort()}
            />
          </div>
        )}
      </section>
      <UpgradeDialog open={upgradeOpen} onOpenChange={setUpgradeOpen} plan={plan} />
      <ProfileDialog
        open={profileOpen}
        onOpenChange={setProfileOpen}
        profile={profile}
        onSaved={setProfile}
      />
    </main>
  );
}
