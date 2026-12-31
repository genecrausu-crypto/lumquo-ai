import { useEffect, useRef, useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import type { ChatStatus } from "ai";
import { Code2, Film, ImagePlus, Loader2, Paperclip, Sparkles, X } from "lucide-react";
import {
  PromptInput,
  PromptInputButton,
  PromptInputFooter,
  PromptInputHeader,
  PromptInputSubmit,
  PromptInputTextarea,
} from "@/components/ai-elements/prompt-input";
import { supabase } from "@/integrations/supabase/client";
import { discardUpload, prepareUpload } from "@/lib/uploads.functions";
import {
  MAX_ATTACHMENTS_PER_MESSAGE,
  UPLOAD_ACCEPT,
  uploadFileProblem,
  uploadKindFor,
  type UploadKind,
  type UploadStatus,
} from "@/lib/upload-rules";
import { cn } from "@/lib/utils";
import { AIAvatar } from "@/components/ai-avatar";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { CHAT_MODELS, resolveChatModel, type ChatModelId } from "@/lib/chat-models";
import { PHOTO_EDITING_ENABLED } from "@/lib/photo-edits";

export type SentAttachment = {
  id: string;
  kind: UploadKind;
  name: string;
  mediaType: string;
  /** Local preview shown until the saved copy is loaded. */
  url: string;
};

type Draft = {
  key: string;
  kind: UploadKind;
  name: string;
  mediaType: string;
  url: string;
  uploadId: string | null;
  state: "uploading" | "ready";
};

export function ChatComposer({
  status,
  onSend,
  onStop,
  modelId,
  onModelChange,
  editPhoto,
  onEditPhotoChange,
  createImage,
  onCreateImageChange,
  codeMode,
  onCodeModeChange,
  centered = false,
  disabled = false,
  sendingDisabled = false,
  uploadStatus = null,
  onAttachBlocked,
  onUploadLimit,
  onUploadsChanged,
}: {
  status: ChatStatus;
  onSend: (text: string, attachments: SentAttachment[], editPhoto?: boolean, createImage?: boolean, modelId?: ChatModelId, codeMode?: boolean) => Promise<void>;
  modelId: ChatModelId;
  onModelChange: (model: ChatModelId) => void;
  editPhoto: boolean;
  onEditPhotoChange: (value: boolean) => void;
  createImage: boolean;
  onCreateImageChange: (value: boolean) => void;
  codeMode: boolean;
  onCodeModeChange: (value: boolean) => void;
  onStop: () => void;
  centered?: boolean;
  disabled?: boolean;
  /** Prevent submission while allowing the user to keep drafting. */
  sendingDisabled?: boolean;
  /** Remaining uploads; null while unknown. */
  uploadStatus?: UploadStatus | null;
  /** Set when attaching is not possible (guests); called instead of opening the picker. */
  onAttachBlocked?: () => void;
  onUploadLimit?: () => void;
  onUploadsChanged?: () => void;
}) {
  const [input, setInput] = useState("");
  const [drafts, setDrafts] = useState<Draft[]>([]);
  const [notice, setNotice] = useState<string | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const prepare = useServerFn(prepareUpload);
  const discard = useServerFn(discardUpload);

  useEffect(() => {
    if (status === "ready" || status === "error") textareaRef.current?.focus();
  }, [status]);

  const busy = status === "submitted" || status === "streaming";
  const uploading = drafts.some((draft) => draft.state === "uploading");
  const canSend = !disabled && !sendingDisabled && !busy && !uploading && (input.trim() !== "" || drafts.length > 0);

  async function attach(files: File[]) {
    setNotice(null);
    let room = MAX_ATTACHMENTS_PER_MESSAGE - drafts.length;
    for (const file of files) {
      if (room <= 0) {
        setNotice(`You can attach up to ${MAX_ATTACHMENTS_PER_MESSAGE} files to one message.`);
        break;
      }
      const kind = uploadKindFor(file.type);
      const problem = uploadFileProblem(file.type, file.size);
      if (problem || !kind) {
        setNotice(problem ?? "That file can’t be attached.");
        continue;
      }
      room -= 1;
      const key = crypto.randomUUID();
      const url = URL.createObjectURL(file);
      const drop = () => {
        URL.revokeObjectURL(url);
        setDrafts((current) => current.filter((draft) => draft.key !== key));
      };
      setDrafts((current) => [
        ...current,
        {
          key,
          kind,
          name: file.name,
          mediaType: file.type,
          url,
          uploadId: null,
          state: "uploading",
        },
      ]);
      try {
        const reserved = await prepare({
          data: { name: file.name, mediaType: file.type, sizeBytes: file.size },
        });
        if (!reserved.ok) {
          drop();
          setNotice(reserved.error);
          if (reserved.upgrade) onUploadLimit?.();
          continue;
        }
        const { error } = await supabase.storage
          .from("chat-uploads")
          .uploadToSignedUrl(reserved.path, reserved.token, file, { contentType: file.type });
        if (error) {
          drop();
          void discard({ data: { id: reserved.id } }).catch(() => undefined);
          setNotice(`“${file.name}” couldn’t be uploaded. Please try again.`);
          continue;
        }
        setDrafts((current) =>
          current.map((draft) =>
            draft.key === key ? { ...draft, uploadId: reserved.id, state: "ready" } : draft,
          ),
        );
      } catch {
        drop();
        setNotice(`“${file.name}” couldn’t be uploaded. Please try again.`);
      }
    }
    onUploadsChanged?.();
  }

  function remove(draft: Draft) {
    URL.revokeObjectURL(draft.url);
    setDrafts((current) => current.filter((item) => item.key !== draft.key));
    if (draft.uploadId)
      void discard({ data: { id: draft.uploadId } })
        .catch(() => undefined)
        .then(() => onUploadsChanged?.());
  }

  const allowance =
    uploadStatus && !uploadStatus.unlimited
      ? `${uploadStatus.photosLeft ?? 0} photo and ${uploadStatus.videosLeft ?? 0} video uploads left`
      : "A little clarity. A lot of possibility.";

  return (
    <div className={cn("mx-auto w-full max-w-3xl", centered && "mt-8")}>
      <PromptInput
        className="rounded-3xl border-border bg-card shadow-xl"
        onSubmit={() => {
          if (!canSend) return;
          const attachments = drafts.flatMap((draft) =>
            draft.uploadId
              ? [
                  {
                    id: draft.uploadId,
                    kind: draft.kind,
                    name: draft.name,
                    mediaType: draft.mediaType,
                    url: draft.url,
                  },
                ]
              : [],
          );
          const text = input.trim();
          setInput("");
          setDrafts([]);
          setNotice(null);
          void onSend(text, attachments, editPhoto, createImage, modelId, codeMode);
        }}
      >
        {drafts.length > 0 && (
          <PromptInputHeader className="flex-wrap gap-2 px-4 pt-4">
            {drafts.map((draft) => (
              <div
                key={draft.key}
                className="relative flex h-16 max-w-52 items-center gap-2 overflow-hidden rounded-xl border border-border bg-secondary pr-8 text-left"
              >
                <div className="relative grid size-16 shrink-0 place-items-center bg-background">
                  {draft.kind === "photo" ? (
                    <img src={draft.url} alt="" className="size-full object-cover" />
                  ) : (
                    <Film className="size-5 text-primary" />
                  )}
                  {draft.state === "uploading" && (
                    <div className="absolute inset-0 grid place-items-center bg-background/70">
                      <Loader2 className="size-4 animate-spin text-primary" />
                    </div>
                  )}
                </div>
                <div className="min-w-0">
                  <p className="truncate text-xs text-foreground">{draft.name}</p>
                  <p className="text-[10px] text-muted-foreground">
                    {draft.state === "uploading"
                      ? "Uploading…"
                      : draft.kind === "photo"
                        ? "Photo"
                        : "Video"}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${draft.name}`}
                  onClick={() => remove(draft)}
                  className="absolute right-1.5 top-1.5 grid size-5 place-items-center rounded-full bg-background/80 text-muted-foreground hover:text-foreground"
                >
                  <X className="size-3" />
                </button>
              </div>
            ))}
          </PromptInputHeader>
        )}
        <PromptInputTextarea
          ref={textareaRef}
          disabled={disabled}
          aria-label="Message Lumquo"
          value={input}
          onChange={(event) => setInput(event.target.value)}
          placeholder={editPhoto ? "Describe your photo edit…" : createImage ? "Describe the image you want to create…" : codeMode ? "Describe the script, feature, or code you want to build…" : "Ask anything. Make something. Think out loud."}
          className="min-h-20 px-5 py-5 text-base placeholder:text-muted-foreground/70"
        />
        <PromptInputFooter className="justify-start px-3 pb-3">
          <input
            ref={fileRef}
            type="file"
            multiple
            hidden
            accept={UPLOAD_ACCEPT}
            aria-label="Choose photos or videos"
            onChange={(event) => {
              const files = Array.from(event.target.files ?? []);
              event.target.value = "";
              if (files.length) void attach(files);
            }}
          />
          <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
          <PromptInputButton
            aria-label="Attach photos or videos"
            disabled={disabled}
            className="size-9 rounded-xl text-muted-foreground hover:text-foreground"
            onClick={() => (onAttachBlocked ? onAttachBlocked() : fileRef.current?.click())}
          >
            <Paperclip className="size-4" />
          </PromptInputButton>
          <PromptInputButton
            aria-label={PHOTO_EDITING_ENABLED ? "Edit photo" : "Edit photo (temporarily paused)"}
            aria-pressed={editPhoto}
            disabled={disabled || busy || !PHOTO_EDITING_ENABLED}
            title={PHOTO_EDITING_ENABLED ? "Edit an attached photo" : "Photo editing is temporarily paused while a no-cost image-editing route is unavailable."}
            onClick={() => { onEditPhotoChange(!editPhoto); onCreateImageChange(false); onCodeModeChange(false); }}
            className={cn("h-9 shrink-0 gap-1.5 rounded-xl px-2 text-xs", editPhoto ? "bg-primary/10 text-primary" : "text-muted-foreground")}
          >
            <ImagePlus className="size-4" />{PHOTO_EDITING_ENABLED ? "Edit photo" : "Edit photo · paused"}
          </PromptInputButton>
          <PromptInputButton
            aria-label="Generate image"
            aria-pressed={createImage}
            disabled={disabled || busy}
            onClick={() => {
              onCreateImageChange(!createImage);
              onEditPhotoChange(false);
              onCodeModeChange(false);
            }}
            className={cn("h-9 shrink-0 gap-1.5 rounded-xl px-2 text-xs", createImage ? "bg-primary/10 text-primary" : "text-muted-foreground")}
          >
            <Sparkles className="size-4" />Create image
          </PromptInputButton>
          <PromptInputButton
            aria-label="Code mode"
            aria-pressed={codeMode}
            disabled={disabled || busy}
            onClick={() => {
              onCodeModeChange(!codeMode);
              onEditPhotoChange(false);
              onCreateImageChange(false);
            }}
            className={cn("h-9 shrink-0 gap-1.5 rounded-xl px-2 text-xs", codeMode ? "bg-primary/10 text-primary" : "text-muted-foreground")}
          >
            <Code2 className="size-4" />Code
          </PromptInputButton>
          <div className="flex h-9 shrink-0 items-center gap-1.5 rounded-xl border border-border px-2 text-xs text-muted-foreground">
            <span className="hidden sm:inline">Chat</span>
            <Select
              value={modelId}
              onValueChange={(value) => onModelChange(value as ChatModelId)}
              disabled={disabled || busy}
            >
              <SelectTrigger aria-label="Choose chat model" className="h-8 w-auto min-w-28 gap-2 border-0 bg-transparent px-1.5 shadow-none focus:ring-0">
                <SelectValue>
                  <span className="flex items-center gap-2">
                    <AIAvatar modelId={modelId} className="size-5" />
                    <span className="max-w-28 truncate text-xs text-foreground">{resolveChatModel(modelId).label}</span>
                  </span>
                </SelectValue>
              </SelectTrigger>
              <SelectContent align="end" className="min-w-60">
                {CHAT_MODELS.map((model) => (
                  <SelectItem key={model.id} value={model.id} disabled={!model.enabled} className="py-2.5">
                    <span className="flex items-center gap-2.5">
                      <AIAvatar modelId={model.id} className="size-7" />
                      <span className="flex min-w-0 flex-col items-start">
                        <span className="font-medium text-foreground">{model.label}</span>
                        <span className="text-[10px] text-muted-foreground">{model.description} · {model.provider}</span>
                      </span>
                    </span>
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <p
            role={notice ? "alert" : undefined}
            className={cn(
              "min-w-0 flex-1 pl-1 text-xs",
              notice ? "text-destructive" : "hidden truncate text-muted-foreground sm:block",
            )}
          >
            {notice ?? allowance}
          </p>
          <PromptInputSubmit
            status={status}
            onStop={onStop}
            disabled={!canSend && !busy}
            className="ml-auto size-9 shrink-0 rounded-xl bg-primary text-primary-foreground hover:bg-primary/90"
          />
          </div>
        </PromptInputFooter>
      </PromptInput>
      {!PHOTO_EDITING_ENABLED && <p className="mt-2 px-3 text-xs text-muted-foreground">Photo editing is paused: its current image provider requires credits and is disabled until explicitly approved.</p>}{editPhoto && <p className="mt-2 px-3 text-xs text-muted-foreground">Attach one photo, or edit the latest available photo in this chat.</p>}{createImage && <p className="mt-2 px-3 text-xs text-muted-foreground">Create an original image with Pollinations Classic. Free, no API key, and limited to one image every 45 seconds per IP. Each generation uses one photo allowance. The chat model selector does not affect image generation.</p>}{codeMode && <p className="mt-2 px-3 text-xs text-muted-foreground">Code Mode: build game scripts, apps, tools, and other legitimate code. Lumquo will explain where files belong and how to test them.</p>}
    </div>
  );
}
