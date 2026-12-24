import { createServerFn } from "@tanstack/react-start";
import { getRequest } from "@tanstack/react-start/server";
import type Stripe from "stripe";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { PREMIUM_PRICE_ID as DEFAULT_PREMIUM_PRICE_ID, type PlanId } from "@/lib/plans";

function premiumPriceId() {
  return process.env["PREMIUM_PRICE_ID"]?.trim() || DEFAULT_PREMIUM_PRICE_ID;
}

async function stripeClient() {
  const { default: Stripe } = await import("stripe");
  const key = process.env["STRIPE_SECRET_KEY"];
  if (!key) throw new Error("Payments are not configured yet.");
  return new Stripe(key);
}

async function findCustomer(stripe: Stripe, email: string) {
  const customers = await stripe.customers.list({ email, limit: 1 });
  return customers.data[0] ?? null;
}

function requestOrigin() {
  return new URL(getRequest().url).origin;
}

export type SubscriptionSnapshot = {
  plan: PlanId;
  status: string;
  subscriptionEnd: string | null;
};

export const createPremiumCheckout = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<{ url: string }> => {
    const { data: userData, error: userError } = await context.supabase.auth.getUser();
    const email = userData.user?.email;
    if (userError || !email) throw new Error("Your account email is required for checkout.");
    const stripe = await stripeClient();
    const customer = await findCustomer(stripe, email);
    const origin = requestOrigin();
    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      ...(customer ? { customer: customer.id } : { customer_email: email }),
      client_reference_id: context.userId,
      line_items: [{ price: premiumPriceId(), quantity: 1 }],
      success_url: `${origin}/chat?checkout=success`,
      cancel_url: `${origin}/chat?checkout=canceled`,
      metadata: { user_id: context.userId },
      subscription_data: { metadata: { user_id: context.userId } },
    });
    if (!session.url) throw new Error("Stripe did not return a checkout page.");
    return { url: session.url };
  });

export const refreshSubscription = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .handler(async ({ context }): Promise<SubscriptionSnapshot> => {
    const { data: userData, error: userError } = await context.supabase.auth.getUser();
    const email = userData.user?.email;
    if (userError || !email) throw new Error("Your account could not be verified.");

    // Billing stays disabled in the migration preview until the owner approves and configures Stripe.
    // Avoid polling a missing secret every minute and never overwrite a restored plan row.
    if (!process.env["STRIPE_SECRET_KEY"]) {
      return { plan: "standard", status: "not_configured", subscriptionEnd: null };
    }

    let snapshot: SubscriptionSnapshot = {
      plan: "standard",
      status: "active",
      subscriptionEnd: null,
    };
    let customerId: string | null = null;
    let subscriptionId: string | null = null;
    try {
      const stripe = await stripeClient();
      const customer = await findCustomer(stripe, email);
      customerId = customer?.id ?? null;
      if (customer) {
        const subscriptions = await stripe.subscriptions.list({
          customer: customer.id,
          status: "active",
          limit: 10,
        });
        const subscription = subscriptions.data.find((item) =>
          item.items.data.some((line) => line.price.id === premiumPriceId()),
        );
        const premiumItem = subscription?.items.data.find(
          (line) => line.price.id === premiumPriceId(),
        );
        if (subscription && premiumItem) {
          subscriptionId = subscription.id;
          snapshot = {
            plan: "premium",
            status: subscription.status,
            subscriptionEnd: new Date(premiumItem.current_period_end * 1000).toISOString(),
          };
        }
      }
    } catch (error) {
      console.error("Stripe subscription verification failed", error);
      throw new Error("Your subscription status could not be refreshed. Please try again.");
    }

    const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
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
    const { data: userData, error: userError } = await context.supabase.auth.getUser();
    const email = userData.user?.email;
    if (userError || !email) throw new Error("Your account could not be verified.");
    const stripe = await stripeClient();
    const customer = await findCustomer(stripe, email);
    if (!customer) throw new Error("No Stripe customer exists for this account yet.");
    const session = await stripe.billingPortal.sessions.create({
      customer: customer.id,
      return_url: `${requestOrigin()}/chat`,
    });
    return { url: session.url };
  });
