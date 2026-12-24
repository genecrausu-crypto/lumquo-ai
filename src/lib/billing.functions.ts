import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import type Stripe from "stripe";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import type { PlanId } from "@/lib/plans";

function premiumPriceId() {
  const value = process.env["PREMIUM_PRICE_ID"]?.trim();
  if (!value || !value.startsWith("price_")) {
    throw new Error("Premium billing is not configured yet. Please try again later.");
  }
  return value;
}

async function stripeClient() {
  const { default: Stripe } = await import("stripe");
  const key = process.env["STRIPE_SECRET_KEY"]?.trim();
  // This migration branch is deliberately test-mode only. Never accept a live key here.
  if (!key || !key.startsWith("sk_test_")) {
    throw new Error("Stripe test mode is not configured yet.");
  }
  return new Stripe(key);
}

function requestOrigin() {
  const request = getRequest();
  const origin = new URL(request.url).origin;
  const host = new URL(request.url).hostname;
  if (host !== "localhost" && !host.endsWith(".vercel.app")) {
    throw new Error("Checkout is unavailable on this host.");
  }
  return origin;
}

export type SubscriptionSnapshot = {
  plan: PlanId;
  status: string;
  subscriptionEnd: string | null;
};

async function customerForUser(stripe: Stripe, userId: string, email: string) {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const { data } = await supabaseAdmin
    .from("subscriptions")
    .select("provider_customer_id")
    .eq("user_id", userId)
    .maybeSingle();

  if (data?.provider_customer_id) {
    const customer = await stripe.customers.retrieve(data.provider_customer_id);
    if (!customer.deleted) return customer;
  }

  return stripe.customers.create({
    email,
    metadata: { user_id: userId, app: "lumquo" },
  });
}

export const createPremiumCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ url: string }> => {
    const { data: userData, error: userError } = await context.supabase.auth.getUser();
    const email = userData.user?.email;
    if (userError || !email) throw new Error("Your account email is required for checkout.");

    const stripe = await stripeClient();
    const price = premiumPriceId();
    const customer = await customerForUser(stripe, context.userId, email);
    if (customer.deleted) throw new Error("Your billing customer could not be verified.");

    const origin = requestOrigin();
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      customer: customer.id,
      client_reference_id: context.userId,
      line_items: [{ price, quantity: 1 }],
      success_url: `${origin}/chat?checkout=success`,
      cancel_url: `${origin}/chat?checkout=canceled`,
      metadata: { user_id: context.userId },
      subscription_data: { metadata: { user_id: context.userId } },
      allow_promotion_codes: true,
    });
    if (!session.url) throw new Error("Stripe did not return a checkout page.");
    return { url: session.url };
  });

export const refreshSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<SubscriptionSnapshot> => {
    const { data: userData, error: userError } = await context.supabase.auth.getUser();
    if (userError || !userData.user) throw new Error("Your account could not be verified.");

    const key = process.env["STRIPE_SECRET_KEY"]?.trim();
    if (!key) return { plan: "standard", status: "not_configured", subscriptionEnd: null };
    if (!key.startsWith("sk_test_")) {
      throw new Error("Only Stripe test mode is enabled on this deployment.");
    }

    const stripe = await stripeClient();
    const priceId = premiumPriceId();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("subscriptions")
      .select("provider_customer_id")
      .eq("user_id", context.userId)
      .maybeSingle();

    let snapshot: SubscriptionSnapshot = {
      plan: "standard",
      status: "inactive",
      subscriptionEnd: null,
    };
    let customerId = row?.provider_customer_id ?? null;
    let subscriptionId: string | null = null;

    if (customerId) {
      const customer = await stripe.customers.retrieve(customerId);
      if (!customer.deleted) {
        const subscriptions = await stripe.subscriptions.list({
          customer: customerId,
          status: "all",
          limit: 20,
        });
        const subscription = subscriptions.data
          .filter((item) => item.items.data.some((line) => line.price.id === priceId))
          .sort((a, b) => b.created - a.created)[0];
        const item = subscription?.items.data.find((line) => line.price.id === priceId);
        if (subscription && item) {
          subscriptionId = subscription.id;
          snapshot = {
            plan: subscription.status === "active" ? "premium" : "standard",
            status: subscription.status,
            subscriptionEnd: new Date(item.current_period_end * 1000).toISOString(),
          };
        }
      } else {
        customerId = null;
      }
    }

    const { error: saveError } = await supabaseAdmin.from("subscriptions").upsert(
      {
        user_id: context.userId,
        plan: snapshot.plan,
        status: snapshot.status,
        provider: "stripe",
        provider_customer_id: customerId,
        provider_subscription_id: subscriptionId,
        current_period_end: snapshot.subscriptionEnd,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "user_id" },
    );
    if (saveError) throw new Error("Your verified plan could not be saved.");
    return snapshot;
  });

export const createCustomerPortal = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ url: string }> => {
    const stripe = await stripeClient();
    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
    const { data: row } = await supabaseAdmin
      .from("subscriptions")
      .select("provider_customer_id")
      .eq("user_id", context.userId)
      .maybeSingle();
    if (!row?.provider_customer_id) {
      throw new Error("No Stripe customer exists for this account yet.");
    }
    const session = await stripe.billingPortal.sessions.create({
      customer: row.provider_customer_id,
      return_url: `${requestOrigin()}/chat`,
    });
    return { url: session.url };
  });
