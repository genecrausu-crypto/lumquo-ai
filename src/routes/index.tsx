import { createFileRoute, Link } from "@tanstack/react-router";
import { ArrowRight, Check, MessageCircleMore, Brain, History } from "lucide-react";
import { VelaMark } from "@/components/vela-logo";
import { Button } from "@/components/ui/button";
import { formatPremiumPrice, PLAN_CONFIG } from "@/lib/plans";

export const Route = createFileRoute("/")({
  head: () => ({
    meta: [
      { title: "Vela — A thoughtful AI assistant for your best ideas" },
      {
        name: "description",
        content:
          "Chat with Vela, save every conversation, and upgrade to Premium for deeper reasoning and 500 messages a day.",
      },
      { property: "og:title", content: "Vela — Think further" },
      {
        property: "og:description",
        content: "A warm, precise AI assistant with saved chats and a deeper Premium experience.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: HomePage,
});

const benefits = [
  {
    icon: MessageCircleMore,
    title: "A conversation, not a transaction",
    text: "Vela is warm, candid, and quietly curious — built to help you think, not just to sound confident.",
  },
  {
    icon: History,
    title: "Your thoughts stay with you",
    text: "Named conversations are saved privately to your account, ready whenever you return.",
  },
  {
    icon: Brain,
    title: "Depth when you need it",
    text: "Premium brings high-effort reasoning and longer answers to complex questions and ambitious work.",
  },
];

function HomePage() {
  return (
    <main className="min-h-screen bg-background">
      <nav className="mx-auto flex h-20 max-w-7xl items-center justify-between px-5 sm:px-8">
        <span className="inline-flex items-center gap-2.5">
          <VelaMark className="size-7 text-primary" />
          <span className="font-display text-3xl tracking-[-0.03em]">Vela</span>
        </span>
        <div className="flex items-center gap-2">
          <Button asChild variant="ghost">
            <Link to="/auth">Sign in</Link>
          </Button>
          <Button asChild className="rounded-full">
            <Link to="/chat">
              Open Vela <ArrowRight className="size-4" />
            </Link>
          </Button>
        </div>
      </nav>
      <section className="mx-auto grid max-w-7xl items-center gap-14 px-5 pb-24 pt-16 sm:px-8 lg:grid-cols-[1.05fr_0.95fr] lg:pt-24">
        <div>
          <p className="mb-6 text-xs font-semibold uppercase tracking-[0.24em] text-primary">
            Your thoughtful AI assistant
          </p>
          <h1 className="max-w-3xl font-display text-6xl leading-[0.94] tracking-[-0.045em] sm:text-7xl lg:text-8xl">
            Give your ideas
            <br />
            <em className="font-normal text-primary">somewhere to go.</em>
          </h1>
          <p className="mt-7 max-w-xl text-lg leading-8 text-muted-foreground">
            Ask a small question or bring your biggest project. Vela meets you with clarity,
            curiosity, and a conversation worth returning to.
          </p>
          <div className="mt-9 flex flex-wrap gap-3">
            <Button asChild size="lg" className="h-12 rounded-full px-6">
              <Link to="/chat">
                Start a conversation <ArrowRight />
              </Link>
            </Button>
            <Button asChild size="lg" variant="outline" className="h-12 rounded-full px-6">
              <Link to="/auth">Sign in to saved chats</Link>
            </Button>
          </div>
          <p className="mt-5 text-xs text-muted-foreground">
            Free to begin · No card required for Standard
          </p>
        </div>
        <div className="relative mx-auto w-full max-w-lg">
          <div className="absolute -inset-6 -z-10 rounded-[3rem] bg-secondary/70 blur-2xl" />
          <div className="rounded-[2rem] border border-border bg-card p-5 shadow-[0_30px_80px_-35px_color-mix(in_oklab,var(--foreground)_35%,transparent)] sm:p-7">
            <div className="mb-8 flex items-center gap-2 border-b border-border pb-5">
              <VelaMark className="size-6 text-primary" />
              <span className="text-sm font-semibold">A fresh perspective</span>
            </div>
            <div className="ml-auto max-w-[85%] rounded-2xl bg-chat-user px-4 py-3 text-sm leading-6 text-chat-user-foreground">
              I have too many ideas. How do I choose which one to start?
            </div>
            <div className="mt-7 flex gap-3">
              <VelaMark className="mt-1 size-6 shrink-0 text-primary" />
              <div className="text-[15px] leading-7">
                <p className="font-medium">Let’s make the choice smaller.</p>
                <p className="mt-2 text-muted-foreground">
                  Which idea would still interest you if nobody else ever saw it? Start there —
                  curiosity is often a better compass than urgency.
                </p>
              </div>
            </div>
            <div className="mt-8 rounded-xl border border-border bg-background px-4 py-3 text-sm text-muted-foreground">
              Ask a follow-up…
            </div>
          </div>
        </div>
      </section>
      <section className="border-y border-border bg-secondary/35">
        <div className="mx-auto grid max-w-7xl gap-10 px-5 py-20 sm:px-8 lg:grid-cols-3">
          {benefits.map(({ icon: Icon, title, text }) => (
            <div key={title}>
              <Icon className="mb-5 size-5 text-primary" />
              <h2 className="font-display text-2xl">{title}</h2>
              <p className="mt-3 text-sm leading-7 text-muted-foreground">{text}</p>
            </div>
          ))}
        </div>
      </section>
      <section className="mx-auto max-w-5xl px-5 py-24 text-center sm:px-8">
        <p className="text-xs font-semibold uppercase tracking-[0.2em] text-primary">
          Simple plans
        </p>
        <h2 className="mt-4 font-display text-5xl tracking-[-0.03em]">
          Start free. Think further with Premium.
        </h2>
        <div className="mx-auto mt-12 grid max-w-3xl gap-5 text-left sm:grid-cols-2">
          <div className="rounded-3xl border border-border bg-card p-7">
            <p className="font-semibold">Standard</p>
            <p className="mt-3 font-display text-5xl">Free</p>
            <p className="mt-2 text-sm text-muted-foreground">For everyday questions and ideas.</p>
            <ul className="mt-7 space-y-3 text-sm">
              <Feature text="20 messages each day" />
              <Feature text="Quick, clear reasoning" />
              <Feature text="Private saved conversations" />
            </ul>
            <Button asChild variant="outline" className="mt-8 w-full">
              <Link to="/chat">Start with Standard</Link>
            </Button>
          </div>
          <div className="rounded-3xl border-2 border-primary bg-card p-7">
            <p className="font-semibold">Premium</p>
            <p className="mt-3 font-display text-5xl">
              {formatPremiumPrice()}
              <span className="ml-1 font-sans text-sm text-muted-foreground">/ month</span>
            </p>
            <p className="mt-2 text-sm text-muted-foreground">{PLAN_CONFIG.premium.description}</p>
            <ul className="mt-7 space-y-3 text-sm">
              <Feature text="500 messages each day" />
              <Feature text="Deeper, high-effort reasoning" />
              <Feature text="Longer, more thorough answers" />
            </ul>
            <Button asChild className="mt-8 w-full">
              <Link to="/chat">
                Choose Premium <ArrowRight />
              </Link>
            </Button>
          </div>
        </div>
      </section>
      <footer className="border-t border-border px-5 py-8 text-center text-xs text-muted-foreground">
        Vela — a calmer place to think.
      </footer>
    </main>
  );
}

function Feature({ text }: { text: string }) {
  return (
    <li className="flex items-center gap-2">
      <Check className="size-4 text-primary" />
      {text}
    </li>
  );
}
