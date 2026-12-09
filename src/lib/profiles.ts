import { supabase } from "@/integrations/supabase/client";
import type { Tables } from "@/integrations/supabase/types";
import { requireUser } from "@/lib/chat-history";

export type Profile = Tables<"profiles">;
export type ResponseStyle = "concise" | "balanced" | "detailed";

export function responseStyleFrom(profile: Profile | null): ResponseStyle {
  if (
    !profile?.preferences ||
    typeof profile.preferences !== "object" ||
    Array.isArray(profile.preferences)
  )
    return "balanced";
  const value =
    "responseStyle" in profile.preferences ? profile.preferences["responseStyle"] : null;
  return value === "concise" || value === "detailed" || value === "balanced" ? value : "balanced";
}

export async function getProfile() {
  const user = await requireUser();
  const { data, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("id", user.id)
    .maybeSingle();
  if (error) throw new Error("Your profile could not be loaded.");
  if (data) return data;
  const { data: created, error: createError } = await supabase
    .from("profiles")
    .insert({
      id: user.id,
      display_name:
        typeof user.user_metadata["full_name"] === "string"
          ? user.user_metadata["full_name"]
          : null,
      avatar_url:
        typeof user.user_metadata["avatar_url"] === "string"
          ? user.user_metadata["avatar_url"]
          : null,
    })
    .select("*")
    .single();
  if (createError) throw new Error("Your profile could not be created.");
  return created;
}

export async function saveProfile(input: {
  displayName: string;
  avatarUrl: string;
  responseStyle: ResponseStyle;
}) {
  const user = await requireUser();
  const { data, error } = await supabase
    .from("profiles")
    .update({
      display_name: input.displayName.trim() || null,
      avatar_url: input.avatarUrl.trim() || null,
      preferences: { responseStyle: input.responseStyle },
      updated_at: new Date().toISOString(),
    })
    .eq("id", user.id)
    .select("*")
    .single();
  if (error) throw new Error("Your profile changes could not be saved.");
  return data;
}
