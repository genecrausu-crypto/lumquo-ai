import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/integrations/supabase/types";
import { resolvePlan, type PlanId } from "@/lib/plans";

export type Access = { plan: PlanId; isOwner: boolean };

/** Reads the person's plan and owner role from rows only the server can write. */
export async function getAccess(
  supabase: SupabaseClient<Database>,
  userId: string,
): Promise<Access> {
  const [{ data: subscription }, { data: role }] = await Promise.all([
    supabase
      .from("subscriptions")
      .select("plan,status,current_period_end")
      .eq("user_id", userId)
      .maybeSingle(),
    supabase
      .from("user_roles")
      .select("role")
      .eq("user_id", userId)
      .eq("role", "owner")
      .maybeSingle(),
  ]);
  return { plan: resolvePlan(subscription), isOwner: Boolean(role) };
}
