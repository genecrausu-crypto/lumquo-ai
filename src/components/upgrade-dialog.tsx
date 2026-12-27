import { useState } from "react";
import { useServerFn } from "@tanstack/react-start";
import { ArrowUpRight, Check, ExternalLink, Sparkles } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { PLAN_CONFIG, PLAN_FEATURES, formatPlanPrice, type PaidPlanId, type PlanId } from "@/lib/plans";
import { createCustomerPortal, createPlanCheckout } from "@/lib/billing.functions";
import { LumquoMark } from "@/components/lumquo-logo";

const planOrder: PlanId[] = ["standard", "plus", "premium"];

export function UpgradeDialog({ open, onOpenChange, plan }: { open: boolean; onOpenChange: (open: boolean) => void; plan: PlanId }) {
  const [pending, setPending] = useState<PlanId | "portal" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const startCheckout = useServerFn(createPlanCheckout);
  const openPortal = useServerFn(createCustomerPortal);

  async function run(action: () => Promise<{ url: string }>, target: PlanId | "portal") {
    setPending(target);
    setError(null);
    try {
      const { url } = await action();
      window.location.assign(url);
    } catch (reason: unknown) {
      setError(reason instanceof Error ? reason.message : "Stripe could not be opened. Please try again.");
      setPending(null);
    }
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[92dvh] max-w-5xl gap-0 overflow-y-auto border-border bg-popover p-0 sm:rounded-3xl">
        <div className="border-b border-border bg-secondary/45 px-6 py-8 text-center sm:px-10">
          <LumquoMark className="mx-auto mb-4 size-9 text-primary" />
          <DialogHeader>
            <DialogTitle className="font-display text-4xl font-normal tracking-[-0.03em]">One workspace. More ways to create.</DialogTitle>
            <DialogDescription className="mx-auto mt-2 max-w-2xl text-sm leading-6">Chat freely, then unlock more creative capacity, coding tools and connected workflows as you grow.</DialogDescription>
          </DialogHeader>
        </div>
        <div className="grid gap-4 p-5 md:grid-cols-3 md:p-7">
          {planOrder.map((id) => {
            const config = PLAN_CONFIG[id];
            const current = plan === id;
            const paid = id !== "standard";
            const isPro = id === "premium";
            return (
              <section key={id} className={`relative flex flex-col rounded-2xl border bg-card p-5 ${isPro ? "border-primary/80 shadow-[0_0_0_1px_hsl(var(--primary)/.18)]" : "border-border"}`}>
                {isPro && <span className="mb-3 inline-flex w-fit items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-[10px] font-bold uppercase tracking-wider text-primary"><Sparkles className="size-3" /> Most capable</span>}
                <p className="text-sm font-semibold">{config.name}</p>
                <div className="mt-3 flex items-end gap-1"><span className="font-display text-4xl tracking-tight">{formatPlanPrice(id)}</span>{paid && <span className="pb-1 text-sm text-muted-foreground">/ month</span>}</div>
                <p className="mt-2 min-h-12 text-sm leading-5 text-muted-foreground">{config.description}</p>
                <ul className="my-5 flex-1 space-y-3">
                  {PLAN_FEATURES[id].map((feature) => <li key={feature} className="flex items-start gap-2 text-sm leading-5"><Check className="mt-0.5 size-4 shrink-0 text-primary" /><span>{feature}</span></li>)}
                </ul>
                {current ? paid ? (
                  <Button variant="outline" className="w-full" disabled={pending !== null} onClick={() => void run(() => openPortal(), "portal")}>{pending === "portal" ? "Opening billing…" : "Manage subscription"} <ExternalLink className="size-4" /></Button>
                ) : <Button variant="outline" className="w-full" disabled>Your current plan</Button> : paid && plan === "standard" ? (
                  <Button className="w-full" disabled={pending !== null} onClick={() => void run(() => startCheckout({ data: { plan: id as PaidPlanId } }), id)}>{pending === id ? "Opening Stripe…" : `Choose ${config.name}`} <ArrowUpRight className="size-4" /></Button>
                ) : <Button variant="outline" className="w-full" disabled>{planOrder.indexOf(id) < planOrder.indexOf(plan) ? "Included in your plan" : "Manage current plan"}</Button>}
              </section>
            );
          })}
        </div>
        <p className="px-7 pb-5 text-center text-xs leading-5 text-muted-foreground">Chat does not have a visible daily message quota. Creative generations and intensive agent tasks use fair-use limits or credits. Some integrations are rolling out and require supported app permissions.</p>
        {error && <p role="alert" className="mx-8 mb-6 rounded-lg bg-destructive/5 px-4 py-3 text-center text-sm text-destructive">{error}</p>}
      </DialogContent>
    </Dialog>
  );
}
