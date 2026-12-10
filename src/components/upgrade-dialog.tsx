import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { Check, ArrowUpRight, ExternalLink } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { PLAN_CONFIG, formatPremiumPrice, type PlanId } from "@/lib/plans";
import { createCustomerPortal, createPremiumCheckout } from "@/lib/billing.functions";
import { LumquoMark } from "@/components/lumquo-logo";

const standardFeatures = [
  "20 messages each day",
  "Quick, clear reasoning",
  "5 drawn videos a day, up to 1 minute each",
  "8 photo and 8 video uploads every 3 days",
  "Saved conversation history",
];
const premiumFeatures = [
  "500 messages each day",
  "Deeper, high-effort reasoning",
  "Longer, more thorough answers",
  "10 drawn videos a day, up to 8 minutes each",
  "Unlimited photo and video uploads",
  "Saved conversation history",
];

export function UpgradeDialog({
  open,
  onOpenChange,
  plan,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  plan: PlanId;
}) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const startCheckout = useServerFn(createPremiumCheckout);
  const openPortal = useServerFn(createCustomerPortal);

  async function run(action: () => Promise<{ url: string }>) {
    setPending(true);
    setError(null);
    try {
      const { url } = await action();
      window.location.assign(url);
    } catch (reason: unknown) {
      setError(
        reason instanceof Error ? reason.message : "Stripe could not be opened. Please try again.",
      );
      setPending(false);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-3xl gap-0 overflow-y-auto border-border bg-popover p-0 sm:rounded-3xl">
        <div className="border-b border-border bg-secondary/55 px-6 py-8 text-center sm:px-10">
          <LumquoMark className="mx-auto mb-4 size-9 text-primary" />
          <DialogHeader>
            <DialogTitle className="font-display text-4xl font-normal tracking-[-0.03em]">
              More room for your best thinking
            </DialogTitle>
            <DialogDescription className="mx-auto mt-2 max-w-lg text-sm leading-6">
              Keep the same calm Lumquo experience, with deeper reasoning and much more space to
              explore.
            </DialogDescription>
          </DialogHeader>
        </div>
        <div className="grid gap-4 p-5 sm:grid-cols-2 sm:p-8">
          <PlanCard
            name="Standard"
            price="Free"
            description={PLAN_CONFIG.standard.description}
            features={standardFeatures}
            current={plan === "standard"}
            actionLabel={plan === "premium" ? "Manage subscription" : "Your current plan"}
            {...(plan === "premium" ? { onAction: () => void run(() => openPortal()) } : {})}
          />
          <div className="relative rounded-2xl border-2 border-primary bg-card p-6">
            <span className="absolute right-4 top-4 rounded-full bg-accent px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-accent-foreground">
              Recommended
            </span>
            <p className="text-sm font-semibold">Premium</p>
            <div className="mt-3 flex items-end gap-1">
              <span className="font-display text-4xl">{formatPremiumPrice()}</span>
              <span className="pb-1 text-sm text-muted-foreground">/ month</span>
            </div>
            <p className="mt-2 min-h-10 text-sm leading-5 text-muted-foreground">
              {PLAN_CONFIG.premium.description}
            </p>
            <ul className="my-6 space-y-3">
              {premiumFeatures.map((feature) => (
                <Feature key={feature} text={feature} />
              ))}
            </ul>
            {plan === "premium" ? (
              <Button
                className="w-full"
                disabled={pending}
                onClick={() => void run(() => openPortal())}
              >
                Manage subscription <ExternalLink className="size-4" />
              </Button>
            ) : (
              <Button
                className="w-full"
                disabled={pending}
                onClick={() => void run(() => startCheckout())}
              >
                {pending ? "Opening Stripe…" : `Upgrade for ${formatPremiumPrice()}/month`}{" "}
                <ArrowUpRight className="size-4" />
              </Button>
            )}
            <p className="mt-3 text-center text-xs leading-5 text-muted-foreground">
              Secure checkout by Stripe. Cancel anytime.
            </p>
          </div>
        </div>
        {error && (
          <p
            role="alert"
            className="mx-8 mb-6 rounded-lg bg-destructive/5 px-4 py-3 text-center text-sm text-destructive"
          >
            {error}
          </p>
        )}
      </DialogContent>
    </Dialog>
  );
}

function PlanCard({
  name,
  price,
  description,
  features,
  current,
  actionLabel,
  onAction,
}: {
  name: string;
  price: string;
  description: string;
  features: string[];
  current: boolean;
  actionLabel: string;
  onAction?: () => void;
}) {
  return (
    <div className="rounded-2xl border border-border bg-card p-6">
      <p className="text-sm font-semibold">{name}</p>
      <div className="mt-3 flex items-end gap-1">
        <span className="font-display text-4xl">{price}</span>
      </div>
      <p className="mt-2 min-h-10 text-sm leading-5 text-muted-foreground">{description}</p>
      <ul className="my-6 space-y-3">
        {features.map((feature) => (
          <Feature key={feature} text={feature} />
        ))}
      </ul>
      <Button
        variant="outline"
        className="w-full"
        disabled={current || !onAction}
        onClick={onAction}
      >
        {actionLabel}
      </Button>
    </div>
  );
}

function Feature({ text }: { text: string }) {
  return (
    <li className="flex items-center gap-2.5 text-sm">
      <span className="rounded-full bg-secondary p-1 text-primary">
        <Check className="size-3" />
      </span>
      {text}
    </li>
  );
}
