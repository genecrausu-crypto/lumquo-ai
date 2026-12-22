export type PlanId = "standard" | "premium";

export const PREMIUM_MONTHLY_PRICE = 11.99;
export const PREMIUM_PRODUCT_ID = "prod_Vm64oJqFdgw04m";
export const PREMIUM_PRICE_ID = "price_1UkXsVRr6dBwFaLCXg8digB8";

export const PLAN_CONFIG = {
  standard: {
    id: "standard",
    name: "Standard",
    dailyMessageLimit: 20,
    dailyVideoLimit: 5,
    maxVideoSeconds: 60,
    reasoningEffort: "low",
    maxOutputTokens: 1_200,
    description: "Everyday answers with quick, clear thinking.",
  },
  premium: {
    id: "premium",
    name: "Premium",
    dailyMessageLimit: 500,
    dailyVideoLimit: 10,
    maxVideoSeconds: 480,
    reasoningEffort: "high",
    maxOutputTokens: 5_000,
    description: "Deeper reasoning, longer answers, and room for ambitious work.",
  },
} as const;

export function getPlanConfig(plan: string | null | undefined) {
  return plan === "premium" ? PLAN_CONFIG.premium : PLAN_CONFIG.standard;
}

/** Only the server-verified owner is exempt from daily chat quotas. */
export function messageAllowance(plan: PlanId, isOwner: boolean): number | null {
  return isOwner ? null : getPlanConfig(plan).dailyMessageLimit;
}

export function formatPremiumPrice() {
  return `$${PREMIUM_MONTHLY_PRICE.toFixed(2)}`;
}

export function resolvePlan(
  subscription: { plan: string; status: string; current_period_end: string | null } | null,
): PlanId {
  if (!subscription || subscription.plan !== "premium" || subscription.status !== "active")
    return "standard";
  const end = subscription.current_period_end ? Date.parse(subscription.current_period_end) : null;
  return !end || end > Date.now() ? "premium" : "standard";
}

/** Video allowance; the app owner has no daily limit and the longest length. */
export function videoAllowance(plan: PlanId, isOwner: boolean) {
  const config = getPlanConfig(isOwner ? "premium" : plan);
  return {
    dailyLimit: isOwner ? null : config.dailyVideoLimit,
    maxSeconds: config.maxVideoSeconds,
  };
}
