import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useEffect } from "react";
import { ArrowLeft } from "lucide-react";
import { AuthButtons } from "@/components/auth-buttons";
import { LumquoMark } from "@/components/lumquo-logo";
import { supabase } from "@/integrations/supabase/client";

export const Route = createFileRoute("/auth")({
  head: () => ({
    meta: [
      { title: "Sign in to Lumquo — Your thoughtful AI assistant" },
      {
        name: "description",
        content:
          "Sign in to save your Lumquo conversations and access your AI assistant on any device.",
      },
      { property: "og:title", content: "Sign in to Lumquo" },
      {
        property: "og:description",
        content: "Your ideas, questions, and conversations — together wherever you sign in.",
      },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary_large_image" },
    ],
  }),
  component: AuthPage,
});

function AuthPage() {
  const navigate = useNavigate();

  useEffect(() => {
    const requested = new URLSearchParams(window.location.search).get("redirectTo");
    const safeTarget =
      requested?.startsWith("/") && !requested.startsWith("//") ? requested : "/chat";
    void supabase.auth.getUser().then(({ data }) => {
      if (data.user) window.location.assign(safeTarget);
    });
  }, [navigate]);

  return (
    <main className="grid min-h-screen bg-background lg:grid-cols-[1.05fr_0.95fr]">
      <section className="relative hidden overflow-hidden bg-sidebar p-12 text-sidebar-foreground lg:flex lg:flex-col lg:justify-between">
        <Link to="/" className="inline-flex items-center gap-3 font-display text-3xl">
          <LumquoMark className="size-8 text-sidebar-primary" /> Lumquo
        </Link>
        <div className="max-w-xl">
          <p className="mb-5 text-xs font-semibold uppercase tracking-[0.22em] text-sidebar-primary">
            A place to think
          </p>
          <h1 className="font-display text-6xl leading-[0.98] tracking-[-0.035em]">
            Pick up a thought.
            <br />
            See where it goes.
          </h1>
          <p className="mt-7 max-w-md text-lg leading-8 text-sidebar-foreground/70">
            Lumquo brings your questions, half-formed ideas, and ambitious projects into one calm
            conversation.
          </p>
        </div>
        <p className="text-sm text-sidebar-foreground/50">
          Private by design. Yours on every device.
        </p>
      </section>
      <section className="flex items-center justify-center px-6 py-12">
        <div className="w-full max-w-sm">
          <Link
            to="/"
            className="mb-12 inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"
          >
            <ArrowLeft className="size-4" /> Back to Lumquo
          </Link>
          <LumquoMark className="mb-8 size-11 text-primary lg:hidden" />
          <p className="mb-3 text-xs font-semibold uppercase tracking-[0.18em] text-primary">
            Welcome
          </p>
          <h2 className="font-display text-5xl tracking-[-0.03em]">Continue thinking</h2>
          <p className="mb-9 mt-4 leading-7 text-muted-foreground">
            Sign in to save every conversation and pick up where you left off.
          </p>
          <AuthButtons />
          <p className="mt-8 text-center text-xs leading-5 text-muted-foreground">
            By continuing, you agree to use Lumquo thoughtfully and responsibly.
          </p>
        </div>
      </section>
    </main>
  );
}
