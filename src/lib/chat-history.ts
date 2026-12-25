import type { UIMessage } from "ai";
import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { deriveThreadTitle } from "@/lib/thread-title";
import type { PlanId } from "@/lib/plans";
import { storedFileParts } from "@/lib/chat-attachments";
import { editedPhotoParts, EDITED_PHOTO_PREFIX } from "@/lib/photo-edits";

/** A saved file is referenced by id until its viewing link is fetched. */
export const SAVED_FILE_PREFIX = "upload:";

export type ChatThread = Tables<"threads">;

export async function requireUser() {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error("Please sign in again.");
  return data.user;
}

export async function listThreads() {
  const user = await requireUser();
  const { data, error } = await supabase
    .from("threads")
    .select("*")
    .eq("user_id", user.id)
    .order("updated_at", { ascending: false });
  if (error) throw new Error("Your conversations could not be loaded.");
  return data ?? [];
}

export async function ensureThread(threadId: string, firstMessage: string) {
  const user = await requireUser();
  const { error } = await supabase.from("threads").upsert(
    {
      id: threadId,
      user_id: user.id,
      title: deriveThreadTitle(firstMessage),
    },
    { onConflict: "id", ignoreDuplicates: true },
  );
  if (error) throw new Error("Your conversation could not be created.");
}

export async function loadThreadMessages(threadId: string): Promise<UIMessage[]> {
  const user = await requireUser();
  const { data, error } = await supabase
    .from("messages")
    .select("*")
    .eq("thread_id", threadId)
    .eq("user_id", user.id)
    .order("created_at", { ascending: true });
  if (error) throw new Error("This conversation could not be loaded.");

  return (data ?? []).map((message) => ({
    id: message.id,
    role: message.role === "assistant" ? "assistant" : "user",
    parts: [
      ...editedPhotoParts(message.parts).map((file) => ({
        type: "file" as const,
        mediaType: "image/png",
        filename: file.name,
        url: `${EDITED_PHOTO_PREFIX}${message.id}`,
      })),
      ...storedFileParts(message.parts).map((file) => ({
        type: "file" as const,
        mediaType: file.mediaType,
        filename: file.name,
        url: `${SAVED_FILE_PREFIX}${file.uploadId}`,
      })),
      ...(Array.isArray(message.parts)
        ? message.parts.filter(
            (part): part is { type: "text"; text: string; modelId?: string } =>
              typeof part === "object" &&
              part !== null &&
              "type" in part &&
              part["type"] === "text" &&
              "text" in part &&
              typeof part["text"] === "string",
          ).map((part) => ({
            type: "text" as const,
            text: part.text,
            ...(typeof part.modelId === "string" ? { modelId: part.modelId } : {}),
          }))
        : []),
    ],
  }));
}

export async function removeThread(threadId: string) {
  const user = await requireUser();
  const { error } = await supabase
    .from("threads")
    .delete()
    .eq("id", threadId)
    .eq("user_id", user.id);
  if (error) throw new Error("The conversation could not be deleted.");
}

export async function getAccountPlan(): Promise<PlanId> {
  const user = await requireUser();
  const { data } = await supabase
    .from("subscriptions")
    .select("plan,status,current_period_end")
    .eq("user_id", user.id)
    .maybeSingle();
  const activePeriod =
    !data?.current_period_end || Date.parse(data.current_period_end) > Date.now();
  return data?.plan === "premium" && data.status === "active" && activePeriod
    ? "premium"
    : "standard";
}
