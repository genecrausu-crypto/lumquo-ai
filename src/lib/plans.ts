export type PlanId = "standard" | "premium";

export const PREMIUM_MONTHLY_PRICE = 11.99;
export const PREMIUM_PRODUCT_ID = "prod_Vm64oJqFdgw04m";
export const PREMIUM_PRICE_ID = "price_1UkXsVRr6dBwFaLCXg8digB8";

export const PLAN_CONFIG = {
  standard: {
    id: "standard",
    name: "Standard",
    dailyMessageLimit: 20,
    reasoningEffort: "low",
    maxOutputTokens: 1_200,
    description: "Everyday answers with quick, clear thinking.",
  },
  premium: {
    id: "premium",
    name: "Premium",
    dailyMessageLimit: 500,
    reasoningEffort: "high",
    maxOutputTokens: 5_000,
    description: "Deeper reasoning, longer answers, and room for ambitious work.",
  },
} as const;

export function getPlanConfig(plan: string | null | undefined) {
  return plan === "premium" ? PLAN_CONFIG.premium : PLAN_CONFIG.standard;
}

export function formatPremiumPrice() {
  return `$${PREMIUM_MONTHLY_PRICE.toFixed(2)}`;
}
