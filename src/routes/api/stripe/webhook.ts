import { createFileRoute } from "@tanstack/react-router";
import type Stripe from "stripe";

export const Route = createFileRoute("/api/stripe/webhook")({
  server: {
    handlers: {
      POST: async ({ request }) => {
        const secretKey = process.env["STRIPE_SECRET_KEY"]?.trim();
        const webhookSecret = process.env["STRIPE_WEBHOOK_SECRET"]?.trim();
        const signature = request.headers.get("stripe-signature");
        if (!secretKey?.startsWith("sk_test_") || !webhookSecret || !signature) {
          return Response.json({ error: "Webhook is not configured." }, { status: 503 });
        }

        const { default: Stripe } = await import("stripe");
        const stripe = new Stripe(secretKey);
        const payload = await request.text();
        let event: Stripe.Event;
        try {
          event = stripe.webhooks.constructEvent(payload, signature, webhookSecret);
        } catch {
          return Response.json({ error: "Invalid Stripe signature." }, { status: 400 });
        }

        try {
          const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
          let subscription: Stripe.Subscription | null = null;
          let userId: string | null = null;

          if (event.type === "checkout.session.completed") {
            const session = event.data.object as Stripe.Checkout.Session;
            userId = session.metadata?.["user_id"] ?? session.client_reference_id ?? null;
            if (typeof session.subscription === "string") {
              subscription = await stripe.subscriptions.retrieve(session.subscription);
            }
          } else if (
            event.type === "customer.subscription.created" ||
            event.type === "customer.subscription.updated" ||
            event.type === "customer.subscription.deleted"
          ) {
            subscription = event.data.object as Stripe.Subscription;
          } else {
            return Response.json({ received: true, ignored: true });
          }

          if (subscription) {
            userId = subscription.metadata["user_id"] || userId;
            if (!userId) {
              return Response.json(
                { error: "Subscription is missing its account reference." },
                { status: 400 },
              );
            }
            const customerId =
              typeof subscription.customer === "string"
                ? subscription.customer
                : subscription.customer.id;
            const configuredPrices = [
              { plan: "plus", priceId: process.env["PLUS_PRICE_ID"]?.trim() },
              { plan: "premium", priceId: process.env["PREMIUM_PRICE_ID"]?.trim() },
            ].filter((entry) => entry.priceId?.startsWith("price_"));
            const matchedItem = subscription.items.data
              .map((item) => ({ item, plan: configuredPrices.find((entry) => entry.priceId === item.price.id)?.plan }))
              .find((entry) => entry.plan);
            const activePlan = subscription.status === "active" ? matchedItem?.plan : null;
            const { error } = await supabaseAdmin.from("subscriptions").upsert(
              {
                user_id: userId,
                plan: activePlan ?? "standard",
                status: subscription.status,
                provider: "stripe",
                provider_customer_id: customerId,
                provider_subscription_id: subscription.id,
                current_period_end: matchedItem
                  ? new Date(matchedItem.item.current_period_end * 1000).toISOString()
                  : null,
                updated_at: new Date().toISOString(),
              },
              { onConflict: "user_id" },
            );
            if (error) throw error;
          }

          return Response.json({ received: true });
        } catch (error) {
          console.error("Stripe webhook processing failed", error);
          return Response.json({ error: "Webhook processing failed." }, { status: 500 });
        }
      },
    },
  },
});
