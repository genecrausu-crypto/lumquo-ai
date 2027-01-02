import { Link, useNavigate } from "@tanstack/react-router";
import { useCallback, useEffect, useRef, useState, type MouseEvent } from "react";
import { useServerFn } from "@tanstack/react-start";
import type { User } from "@supabase/supabase-js";
import type { ChatStatus, UIMessage } from "ai";
import { Menu, ArrowUpRight, PenLine } from "lucide-react";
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
import { ChatComposer, type SentAttachment } from "@/components/chat-composer";
import { getUploadStatus, getUploadUrls } from "@/lib/uploads.functions";
import type { UploadStatus } from "@/lib/upload-rules";
import { LumquoLogo, LumquoMark } from "@/components/lumquo-logo";
import { AIAvatar } from "@/components/ai-avatar";
import {
  ensureThread,
  getAccountPlan,
  listThreads,
  loadThreadMessages,
  requireUser,
  SAVED_FILE_PREFIX,
  type ChatThread,
} from "@/lib/chat-history";
import { supabase } from "@/integrations/supabase/client";
import { getPlanConfig, type PlanId } from "@/lib/plans";
import { DEFAULT_CHAT_MODEL, resolveChatModel, resolveSelectableChatModel, type ChatModelId } from "@/lib/chat-models";
import { ProfileDialog } from "@/components/profile-dialog";
import { getProfile, type Profile } from "@/lib/profiles";
import { canSendMessage, parseChatChunk } from "@/lib/chat-stream";
import { refreshSubscription } from "@/lib/billing.functions";
import { EDITED_PHOTO_PREFIX } from "@/lib/photo-edits";
import { deliverFile } from "@/lib/download";
import { toast } from "sonner";
import { EditedPhoto } from "@/components/edited-photo";

export function ChatWorkspace({ threadId, guest = false, projectId }: { threadId: string; guest?: boolean; projectId?: string }) {
  const navigate = useNavigate();
  const [threads, setThreads] = useState<ChatThread[]>([]);
  const [messages, setMessages] = useState<UIMessage[]>([]);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [profileOpen, setProfileOpen] = useState(false);
  const [plan, setPlan] = useState<PlanId>("standard");
  const [modelId, setModelId] = useState<ChatModelId>(() => {
    // Restore the last selected model before the composer renders. This also
    // survives ChatWorkspace remounts when the user opens a different thread.
    if (typeof window === "undefined") return DEFAULT_CHAT_MODEL;
    try {
      return resolveSelectableChatModel(window.localStorage.getItem("lumquo.chatModel") ?? undefined).id;
    } catch {
      return DEFAULT_CHAT_MODEL;
    }
  });

  const changeModel = (next: ChatModelId) => {
    const selectable = resolveSelectableChatModel(next).id;
    setModelId(selectable);
    try {
      window.localStorage.setItem("lumquo.chatModel", selectable);
    } catch {
      // Keep the in-memory selection even when browser storage is unavailable.
    }
  };
  const [status, setStatus] = useState<ChatStatus>("ready");
  const [editPhotoMode, setEditPhotoMode] = useState(false);
  const [createImageMode, setCreateImageMode] = useState(false);
  const [codeMode, setCodeMode] = useState(false);
  const [editingPhoto, setEditingPhoto] = useState(false);
  const [loading, setLoading] = useState(!guest);
  const [error, setError] = useState<string | null>(null);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [upgradeOpen, setUpgradeOpen] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const verifySubscription = useServerFn(refreshSubscription);
  const fetchUploadStatus = useServerFn(getUploadStatus);
  const fetchUploadUrls = useServerFn(getUploadUrls);
  const [uploadStatus, setUploadStatus] = useState<UploadStatus | null>(null);
  const [fileUrls, setFileUrls] = useState<Record<string, string>>({});
  const requestedFiles = useRef(new Set<string>());

  const handleCodeActionCapture = useCallback(async (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target;
    if (!(target instanceof Element)) return;

    const button = target.closest<HTMLButtonElement>(
      '[data-streamdown="code-block-copy-button"], [data-streamdown="code-block-download-button"]',
    );
    if (!button) return;

    const action = button.getAttribute("data-streamdown");
    const codeBlock = button.closest<HTMLElement>('[data-streamdown="code-block"]');
    const code = codeBlock?.querySelector("pre code, code")?.textContent ?? "";
    if (!codeBlock || !code) return;

    // Handle these controls here so clipboard and file delivery have reliable fallbacks.
    event.preventDefault();
    event.stopPropagation();

    if (action === "code-block-copy-button") {
      try {
        let copied = false;
        if (navigator.clipboard?.writeText && window.isSecureContext) {
          try {
            await navigator.clipboard.writeText(code);
            copied = true;
          } catch {
            // Fall through to the legacy clipboard path below.
          }
        }

        if (!copied) {
          const textarea = document.createElement("textarea");
          textarea.value = code;
          textarea.setAttribute("readonly", "");
          textarea.style.position = "fixed";
          textarea.style.left = "-9999px";
          document.body.appendChild(textarea);
          textarea.select();
          copied = document.execCommand("copy");
          textarea.remove();
        }

        if (!copied) throw new Error("The browser did not allow clipboard access.");
        toast.success("Code copied to clipboard.");
      } catch {
        toast.error("Couldn’t copy the code. Check your browser clipboard permissions.");
      }
      return;
    }

    if (action === "code-block-download-button") {
      const language = codeBlock.dataset["language"]?.toLowerCase() ?? "";
      const extensions: Record<string, string> = {
        lua: "lua",
        luau: "luau",
        javascript: "js",
        js: "js",
        typescript: "ts",
        ts: "ts",
        tsx: "tsx",
        jsx: "jsx",
        python: "py",
        py: "py",
        csharp: "cs",
        "c#": "cs",
        cpp: "cpp",
        c: "c",
        json: "json",
        html: "html",
        css: "css",
        sql: "sql",
        bash: "sh",
        sh: "sh",
        gdscript: "gd",
        gd: "gd",
      };
      const extension = extensions[language] ?? "txt";
      try {
        await deliverFile(
          new Blob([code], { type: "text/plain;charset=utf-8" }),
          `lumquo-code.${extension}`,
        );
        toast.success("Code download is ready.");
      } catch {
        toast.error("Couldn’t download the code. Please try again.");
      }
    }
  }, []);

  const reloadUploadStatus = useCallback(() => {
    void fetchUploadStatus()
      .then(setUploadStatus)
      .catch(() => undefined);
  }, [fetchUploadStatus]);

  useEffect(() => {
    if (!guest) reloadUploadStatus();
  }, [guest, plan, reloadUploadStatus]);

  // Saved files are private, so their viewing links are fetched for the signed-in owner.
  useEffect(() => {
    const ids = messages
      .flatMap((message) => message.parts)
      .flatMap((part) =>
        part.type === "file" && part.url.startsWith(SAVED_FILE_PREFIX)
          ? [part.url.slice(SAVED_FILE_PREFIX.length)]
          : [],
      )
      .filter((id) => !requestedFiles.current.has(id));
    if (!ids.length) return;
    for (const id of ids) requestedFiles.current.add(id);
    void fetchUploadUrls({ data: { ids } })
      .then((urls) => setFileUrls((current) => ({ ...current, ...urls })))
      .catch(() => undefined);
  }, [messages, fetchUploadUrls]);

  const reloadThreads = useCallback(async () => {
    setThreads(await listThreads());
  }, []);

  useEffect(() => {
    if (guest) return;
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
  }, [guest, reloadThreads, verifySubscription]);

  useEffect(() => {
    let active = true;
    setMessages([]);
    setError(null);
    if (guest) {
      setLoading(false);
      return;
    }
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
  }, [threadId, guest]);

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

  async function sendMessage(text: string, attachments: SentAttachment[] = [], editPhoto = false, createImage = false, selectedModel: ChatModelId = modelId, codeMode = false) {
    if (guest) {
      void navigate({ to: "/auth" });
      return;
    }
    if (!canSendMessage(loading, status, Boolean(abortRef.current))) return;
    // Persist the exact model submitted with this message, not just the value
    // shown by the dropdown. The choice remains selected for the next turn.
    changeModel(selectedModel);
    if (createImage && attachments.length) {
      setError("Remove attachments before creating a new image.");
      return;
    }
    const localUserId = crypto.randomUUID();
    const localAssistantId = crypto.randomUUID();
    const optimistic: UIMessage[] = [
      {
        id: localUserId,
        role: "user",
        parts: [
          ...attachments.map((file) => ({
            type: "file" as const,
            mediaType: file.mediaType,
            filename: file.name,
            url: file.url,
          })),
          ...(text ? [{ type: "text" as const, text }] : []),
        ],
      },
      {
        id: localAssistantId,
        role: "assistant",
        parts: [{ type: "text", text: "", modelId: editPhoto || createImage ? "lumquo-1" : selectedModel } as UIMessage["parts"][number] & { modelId: string }],
      },
    ];
    setMessages((current) => [...current, ...optimistic]);
    setStatus("submitted");
    setEditingPhoto(editPhoto || createImage);
    setError(null);
    const controller = new AbortController();
    abortRef.current = controller;

    try {
      await ensureThread(threadId, text || (attachments[0]?.name ?? "New chat"));
      const { data: sessionData } = await supabase.auth.getSession();
      const token = sessionData.session?.access_token;
      if (!token) throw new Error("Please sign in again.");
      if (createImage) {
        const response = await fetch("/api/mcp/images/create", {
          method: "POST",
          headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
          body: JSON.stringify({ prompt: text, confirmed: true, threadId, ...(projectId ? { projectId, artifactName: "Project image" } : {}) }),
          signal: controller.signal,
        });
        const body = (await response.json().catch(() => null)) as {
          error?: string;
          image?: { id: string; media_type: string; name: string };
        } | null;
        if (!response.ok || !body?.image?.id)
          throw new Error(body?.error ?? "Lumquo couldn’t create the image. Please try again.");
        setMessages((current) => current.map((message) => message.id === localAssistantId ? {
          ...message,
          parts: [
            { type: "text" as const, text: "", modelId: "lumquo-image" },
            { type: "file" as const, mediaType: body.image!.media_type, filename: body.image!.name, url: `${SAVED_FILE_PREFIX}${body.image!.id}` },
          ],
        } : message));
        setStatus("ready");
        reloadUploadStatus();
        void reloadThreads().catch(() => undefined);
        return;
      }
      const response = await fetch("/api/chat", {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ threadId, text, editPhoto, model: selectedModel, codeMode, attachments: attachments.map((file) => file.id), ...(projectId ? { projectId } : {}) }),
        signal: controller.signal,
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as {
          error?: string;
          code?: string;
        } | null;
        if (body?.code === "daily_limit") setUpgradeOpen(true);
        throw new Error(body?.error ?? "Lumquo couldn’t start a reply. Please try again.");
      }
      if (!response.body) throw new Error("The reply stream was unavailable.");

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = "";
      let streamError: string | null = null;
      let completed = false;

      const handleEvent = (event: { type?: string; delta?: unknown; message?: string; messageId?: string }) => {
        if (event.type === "response.output_text.delta" && typeof event.delta === "string") {
          setStatus("streaming");
          updateAssistantText(localAssistantId, event.delta);
        } else if (event.type === "lumquo.photo" && event.messageId) {
          const savedId = event.messageId;
          setMessages((current) => current.map((message) => message.id === localAssistantId ? {
            ...message,
            parts: [...message.parts, { type: "file" as const, mediaType: "image/png", filename: "lumquo-edited-photo.png", url: `${EDITED_PHOTO_PREFIX}${savedId}` }],
          } : message));
        } else if (event.type === "vela.error") {
          streamError = event.message ?? "Lumquo couldn’t finish this answer.";
        } else if (event.type === "vela.completed") {
          completed = true;
        }
      };

      while (true) {
        const { done, value } = await reader.read();
        buffer += decoder.decode(value ?? new Uint8Array(), { stream: !done });
        const chunk = parseChatChunk(buffer, done);
        buffer = chunk.remainder;
        for (const event of chunk.events) handleEvent(event);
        if (done) break;
      }

      if (streamError) throw new Error(streamError);
      if (!completed)
        throw new Error("The answer ended before it could be saved. Please try again.");
      setStatus("ready");
      // A failed background refresh must not hide an already delivered answer.
      void reloadThreads().catch(() => undefined);
      void getAccountPlan()
        .then(setPlan)
        .catch(() => undefined);
    } catch (reason: unknown) {
      if (controller.signal.aborted) {
        setStatus("ready");
      } else {
        setError(reason instanceof Error ? reason.message : "Lumquo couldn’t finish this answer.");
        setStatus("error");
      }
      await reloadThreads().catch(() => undefined);
    } finally {
      if (attachments.length) reloadUploadStatus();
      abortRef.current = null;
    }
  }

  const activeTitle = threads.find((thread) => thread.id === threadId)?.title ?? "New chat";
  const planConfig = getPlanConfig(plan);
  const sidebar = (close?: () => void) =>
    guest ? (
      <div className="flex h-full flex-col bg-sidebar px-5 py-7">
        <Link to="/" aria-label="Lumquo home">
          <LumquoLogo />
        </Link>
        <Button
          variant="outline"
          className="mt-9 justify-start rounded-xl"
          onClick={() => {
            close?.();
          }}
        >
          <PenLine className="size-4" /> New chat
        </Button>
        <div className="flex-1" />
        <div className="rounded-2xl border border-sidebar-border p-4">
          <p className="text-xs text-muted-foreground">Sign in to save your chats.</p>
          <Button asChild className="mt-4 w-full rounded-lg">
            <Link to="/auth">Sign in</Link>
          </Button>
        </div>
      </div>
    ) : (
      <ThreadSidebar
        threads={threads}
        activeThreadId={threadId}
        {...(projectId ? { projectId } : {})}
        plan={plan}
        user={user}
        profile={profile}
        {...(close ? { onClose: close } : {})}
        onThreadsChange={reloadThreads}
        onUpgrade={() => setUpgradeOpen(true)}
        onProfile={() => setProfileOpen(true)}
      />
    );
  const empty = messages.length === 0 && !loading;
  return (
    <main className="flex h-dvh min-h-0 overflow-clip bg-background">
      <aside className="hidden w-64 shrink-0 border-r border-sidebar-border md:block">
        {sidebar()}
      </aside>
      {mobileOpen && (
        <div className="fixed inset-0 z-50 md:hidden">
          <button
            aria-label="Close conversation list"
            className="absolute inset-0 bg-background/80 backdrop-blur-sm"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative h-full w-[86%] max-w-80 shadow-2xl">
            {sidebar(() => setMobileOpen(false))}
          </aside>
        </div>
      )}
      <section className="flex min-h-0 min-w-0 flex-1 flex-col">
        <header className="relative z-10 flex h-20 shrink-0 items-center gap-3 border-b border-border/50 bg-background/80 px-5 backdrop-blur-xl sm:px-8">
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
            <h1 className="truncate text-base font-medium">{empty ? "Lumquo" : activeTitle}</h1>
            <p className="mt-1 flex items-center gap-1.5 text-[11px] text-muted-foreground">
              <span className="size-1.5 rounded-full bg-primary" />
              {planConfig.name}
              {projectId && <span className="ml-2 rounded-full border border-primary/20 bg-primary/5 px-2 py-0.5 text-[10px] text-primary">Project context active</span>}
            </p>
          </div>
          {guest ? (
            <Button asChild variant="outline" size="sm" className="rounded-full">
              <Link to="/auth">Sign in</Link>
            </Button>
          ) : (
            plan === "standard" && (
              <Button
                variant="outline"
                size="sm"
                className="rounded-full"
                onClick={() => setUpgradeOpen(true)}
              >
                Explore Premium <ArrowUpRight className="size-3.5" />
              </Button>
            )
          )}
        </header>
        <Conversation className="min-h-0 flex-1" initial="instant" resize="smooth">
          <ConversationContent
            scrollClassName="lumquo-scroll overflow-y-auto"
            className={
              empty
                ? "flex min-h-full w-full justify-center px-5 pb-16 pt-5"
                : "mx-auto w-full max-w-3xl gap-8 px-5 py-8 sm:px-6"
            }
          >
            {empty ? (
              <ConversationEmptyState className="mx-auto h-auto max-w-3xl gap-0 p-0">
                <div className="lumquo-hero-mark mb-7 grid size-16 place-items-center rounded-[1.35rem] border border-primary/25 bg-primary/10 shadow-[0_0_48px_-16px_var(--primary)]">
                  <LumquoMark className="size-10 text-primary" />
                </div>
                <h2 className="font-display text-4xl leading-tight tracking-[-0.025em] sm:text-6xl">
                  What’s on your <em className="font-normal text-primary">mind?</em>
                </h2>
                <ChatComposer
                  status={status}
                  modelId={modelId}
                  onModelChange={changeModel}
                  editPhoto={editPhotoMode}
                  onEditPhotoChange={setEditPhotoMode}
                  createImage={createImageMode}
                  onCreateImageChange={setCreateImageMode}
                  codeMode={codeMode}
                  onCodeModeChange={setCodeMode}
                  onSend={sendMessage}
                  onStop={() => abortRef.current?.abort()}
                  uploadStatus={uploadStatus}
                  {...(guest ? { onAttachBlocked: () => void navigate({ to: "/auth" }) } : {})}
                  onUploadLimit={() => setUpgradeOpen(true)}
                  onUploadsChanged={reloadUploadStatus}
                  centered
                />
              </ConversationEmptyState>
            ) : (
              <>
                {messages.map((message) => {
                  const text = message.parts
                    .filter((part) => part.type === "text")
                    .map((part) => part.text)
                    .join("");
                  const editedPhotos = message.parts.flatMap((part) =>
                    part.type === "file" && part.url.startsWith(EDITED_PHOTO_PREFIX)
                      ? [part.url.slice(EDITED_PHOTO_PREFIX.length)] : []);
                  const storedModelId = message.parts.reduce<string | undefined>((found, part) => {
                    if (found || part.type !== "text" || !("modelId" in part) || typeof part.modelId !== "string") return found;
                    return part.modelId;
                  }, undefined);
                  const responseModel = resolveChatModel(storedModelId, "lumquo-1");
                  const responseModelLabel = storedModelId === "lumquo-image" ? "Lumquo Image" : responseModel.label;
                  const hasVisibleFiles = message.parts.some(
                    (part) => part.type === "file" && !part.url.startsWith(EDITED_PHOTO_PREFIX),
                  );
                  if (message.role === "assistant" && !text && !editedPhotos.length && !hasVisibleFiles) return null;
                  const files = message.parts.flatMap((part) => {
                    if (part.type !== "file") return [];
                    if (part.url.startsWith(EDITED_PHOTO_PREFIX)) return [];
                    const url = part.url.startsWith(SAVED_FILE_PREFIX)
                      ? fileUrls[part.url.slice(SAVED_FILE_PREFIX.length)]
                      : part.url;
                    return [
                      { url, name: part.filename ?? "Attachment", mediaType: part.mediaType },
                    ];
                  });
                  return (
                    <Message
                      key={message.id}
                      from={message.role}
                      className={message.role === "assistant" ? "max-w-full chat-message-enter" : "max-w-[88%] chat-message-enter chat-message-user"}
                    >
                      {message.role === "assistant" && (
                        <div className="mb-2 flex items-center gap-2 text-xs font-semibold text-primary">
                          <AIAvatar modelId={responseModel.id} className="size-5" />
                          {responseModelLabel}
                        </div>
                      )}
                      {editedPhotos.map((id) => <EditedPhoto key={id} messageId={id} threadId={threadId} />)}
                      {files.length > 0 && (
                        <div className="ml-auto flex flex-wrap justify-end gap-2">
                          {files.map((file, index) =>
                            !file.url ? (
                              <div
                                key={index}
                                className="h-40 w-56 animate-pulse rounded-2xl bg-secondary"
                              />
                            ) : file.mediaType.startsWith("video/") ? (
                              <video
                                key={index}
                                src={file.url}
                                controls
                                playsInline
                                preload="metadata"
                                aria-label={file.name}
                                className="max-h-72 w-full max-w-sm rounded-2xl border border-border bg-black"
                              />
                            ) : (
                              <img
                                key={index}
                                src={file.url}
                                alt={file.name}
                                className="max-h-72 max-w-full rounded-2xl border border-border object-contain"
                              />
                            ),
                          )}
                        </div>
                      )}
                      {text && (
                        <MessageContent
                          className={
                            message.role === "user"
                              ? "rounded-2xl group-[.is-user]:bg-chat-user group-[.is-user]:px-5 group-[.is-user]:py-3 group-[.is-user]:text-chat-user-foreground"
                              : "w-full text-[15px] leading-7"
                          }
                        >
                          <div onClickCapture={handleCodeActionCapture}>
                            <MessageResponse
                              animated={{
                                animation: "fadeIn",
                                duration: 70,
                                easing: "ease-out",
                                sep: "char",
                              }}
                              isAnimating={
                                message.role === "assistant" &&
                                status === "streaming" &&
                                message.id === messages[messages.length - 1]?.id
                              }
                            >
                              {text}
                            </MessageResponse>
                          </div>
                        </MessageContent>
                      )}
                    </Message>
                  );
                })}
                {status === "submitted" && (
                  <div role="status" aria-live="polite" className="lumquo-thinking my-2 flex w-fit items-center gap-3 rounded-2xl border border-primary/15 bg-primary/[0.06] px-4 py-3 text-sm text-foreground/85">
                    <span className="lumquo-thinking-mark"><AIAvatar modelId={editingPhoto ? "lumquo-1" : modelId} className="size-5" /></span>
                    <span className="font-medium">{editingPhoto ? "Working on your image" : `Thinking with ${resolveChatModel(modelId).label}`}</span>
                    <span className="lumquo-thinking-dots" aria-hidden="true"><i /><i /><i /></span>
                  </div>
                )}
                {loading && <Shimmer className="text-sm">Opening your conversation…</Shimmer>}
              </>
            )}
            {error && (
              <div
                role="alert"
                className="mx-auto w-full max-w-3xl rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm leading-6 text-destructive"
              >
                {error}
              </div>
            )}
          </ConversationContent>
          <ConversationScrollButton aria-label="Scroll to latest message" />
        </Conversation>
        {!empty && (
          <div className="shrink-0 bg-gradient-to-t from-background via-background to-background/80 px-4 pb-4 pt-3 sm:px-6 sm:pb-6">
            <ChatComposer
              key={threadId}
              status={status}
              modelId={modelId}
              onModelChange={changeModel}
              editPhoto={editPhotoMode}
              onEditPhotoChange={setEditPhotoMode}
              createImage={createImageMode}
              onCreateImageChange={setCreateImageMode}
              codeMode={codeMode}
              onCodeModeChange={setCodeMode}
              sendingDisabled={loading}
              onSend={sendMessage}
              onStop={() => abortRef.current?.abort()}
              uploadStatus={uploadStatus}
              {...(guest ? { onAttachBlocked: () => void navigate({ to: "/auth" }) } : {})}
              onUploadLimit={() => setUpgradeOpen(true)}
              onUploadsChanged={reloadUploadStatus}
            />
            <p className="mt-3 text-center text-[10px] text-muted-foreground">
              Lumquo can make mistakes. Check important details.
            </p>
          </div>
        )}
      </section>
      {!guest && (
        <>
          <UpgradeDialog open={upgradeOpen} onOpenChange={setUpgradeOpen} plan={plan} />
          <ProfileDialog
            open={profileOpen}
            onOpenChange={setProfileOpen}
            profile={profile}
            onSaved={setProfile}
          />
        </>
      )}
    </main>
  );
}
