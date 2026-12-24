export type PlanId = "standard" | "plus" | "premium";
export type PaidPlanId = Exclude<PlanId, "standard">;

export const PLAN_CONFIG = {
  standard: { id: "standard", name: "Free", monthlyPrice: 0, dailyMessageLimit: null, dailyVideoLimit: 5, maxVideoSeconds: 60, reasoningEffort: "low", maxOutputTokens: 1_500, description: "Explore Lumquo with useful everyday AI tools." },
  plus: { id: "plus", name: "Plus", monthlyPrice: 4.99, dailyMessageLimit: null, dailyVideoLimit: 10, maxVideoSeconds: 180, reasoningEffort: "medium", maxOutputTokens: 3_000, description: "More creative capacity and stronger tools for regular use." },
  premium: { id: "premium", name: "Pro", monthlyPrice: 14.99, dailyMessageLimit: null, dailyVideoLimit: 20, maxVideoSeconds: 480, reasoningEffort: "high", maxOutputTokens: 5_000, description: "The complete Lumquo workspace for ambitious projects." },
} as const;

export const PLAN_FEATURES: Record<PlanId, string[]> = {
  standard: ["Generous AI chat with fair-use protection", "Everyday reasoning and coding help", "Limited image generation and editing credits", "Basic video studio and editor", "A starter allowance for file uploads", "Conversation history and personal projects", "Access to selected integrations as they launch"],
  plus: ["Everything in Free", "Enhanced reasoning and larger working context", "More image generation and editing credits", "More video creation credits and longer projects", "Advanced coding assistance for small projects", "More file uploads and project capacity", "Expanded plugin and app integrations", "Basic automations and reusable workflows"],
  premium: ["Everything in Plus", "Advanced reasoning for complex work", "The largest image and video credit allowance", "Advanced coding agent for multi-file projects", "Priority access to supported creative tools", "Broader integrations, including supported YouTube, Blender and Roblox workflows", "Advanced automations and multi-step workflows", "The highest project, file and context limits", "Early access to newly released workspace tools"],
};

export const PREMIUM_MONTHLY_PRICE = PLAN_CONFIG.premium.monthlyPrice;

export function formatPlanPrice(plan: PlanId) {
  const price = PLAN_CONFIG[plan].monthlyPrice;
  return price === 0 ? "Free" : `$${price.toFixed(2)}`;
}

export function formatPremiumPrice() { return formatPlanPrice("premium"); }

export function getPlanConfig(plan: string | null | undefined) {
  if (plan === "plus") return PLAN_CONFIG.plus;
  if (plan === "premium") return PLAN_CONFIG.premium;
  return PLAN_CONFIG.standard;
}

/** Chat is intentionally not metered by a visible daily message quota. */
export function messageAllowance(_plan: PlanId, _isOwner: boolean): number | null { return null; }

export function resolvePlan(subscription: { plan: string; status: string; current_period_end: string | null } | null): PlanId {
  if (!subscription || !["plus", "premium"].includes(subscription.plan) || subscription.status !== "active") return "standard";
  const end = subscription.current_period_end ? Date.parse(subscription.current_period_end) : null;
  return !end || end > Date.now() ? (subscription.plan as PaidPlanId) : "standard";
}

/** Video allowance; the app owner has no daily limit and the longest length. */
export function videoAllowance(plan: PlanId, isOwner: boolean) {
  const config = getPlanConfig(isOwner ? "premium" : plan);
  return { dailyLimit: isOwner ? null : config.dailyVideoLimit, maxSeconds: config.maxVideoSeconds };
}
