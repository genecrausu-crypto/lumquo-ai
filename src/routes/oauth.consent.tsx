import { createFileRoute, Link } from "@tanstack/react-router";
import { useEffect, useState } from "react";
import { CheckCircle2, ShieldCheck, XCircle } from "lucide-react";
import { LumquoLogo } from "@/components/lumquo-logo";
import { supabase } from "@/integrations/supabase/client";

type AuthorizationDetails = {
  authorization_id?: string;
  client: { name: string };
  redirect_uri: string;
  scope: string;
  redirect_url?: string;
};

export const Route = createFileRoute("/oauth/consent")({
  ssr: false,
  head: () => ({
    meta: [
      { title: "Connect ChatGPT to Lumquo" },
      { name: "description", content: "Review and approve access to your Lumquo account." },
    ],
  }),
  component: OAuthConsentPage,
});

function OAuthConsentPage() {
  const [authorizationId, setAuthorizationId] = useState("");
  const [details, setDetails] = useState<AuthorizationDetails | null>(null);
  const [loading, setLoading] = useState(true);
  const [pending, setPending] = useState<"approve" | "deny" | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    void (async () => {
      const id = new URLSearchParams(window.location.search).get("authorization_id");
      if (!id) {
        setError("This authorization request is missing its ID. Return to the app and try again.");
        setLoading(false);
        return;
      }
      setAuthorizationId(id);
      const { data: userData, error: userError } = await supabase.auth.getUser();
      if (userError || !userData.user) {
        const returnTo = `/oauth/consent?authorization_id=${encodeURIComponent(id)}`;
        window.location.assign(`/auth?redirectTo=${encodeURIComponent(returnTo)}`);
        return;
      }
      const { data, error: detailsError } = await supabase.auth.oauth.getAuthorizationDetails(id);
      if (cancelled) return;
      if (detailsError || !data) {
        setError(detailsError?.message || "This authorization request is invalid or has expired.");
      } else if (!("authorization_id" in data) && "redirect_url" in data) {
        window.location.assign(data.redirect_url);
        return;
      } else {
        setDetails(data as AuthorizationDetails);
      }
      setLoading(false);
    })().catch(() => {
      if (!cancelled) {
        setError("Could not load the authorization request. Please try again.");
        setLoading(false);
      }
    });
    return () => {
      cancelled = true;
    };
  }, []);

  async function decide(decision: "approve" | "deny") {
    if (!authorizationId || pending) return;
    setPending(decision);
    setError("");
    const result =
      decision === "approve"
        ? await supabase.auth.oauth.approveAuthorization(authorizationId)
        : await supabase.auth.oauth.denyAuthorization(authorizationId);
    if (result.error || !result.data?.redirect_url) {
      setError(result.error?.message || "Your decision could not be completed.");
      setPending(null);
      return;
    }
    window.location.assign(result.data.redirect_url);
  }

  const scopes = (details?.scope || "").split(" ").filter(Boolean);
  const permissionLabels: Record<string, string> = {
    openid: "Confirm your Lumquo account identity",
    email: "View your account email address",
    profile: "View your basic profile information",
  };

  return (
    <main className="flex min-h-dvh items-center justify-center bg-background px-5 py-12">
      <section className="w-full max-w-lg rounded-3xl border border-border bg-card p-7 shadow-sm sm:p-9">
        <Link to="/" className="inline-flex">
          <LumquoLogo />
        </Link>
        <div className="mt-9 flex size-12 items-center justify-center rounded-2xl bg-primary/10 text-primary">
          <ShieldCheck className="size-6" />
        </div>
        <p className="mt-6 text-xs font-semibold uppercase tracking-[0.18em] text-primary">
          Secure connection
        </p>
        <h1 className="mt-2 text-3xl font-semibold tracking-tight">Connect to Lumquo</h1>
        {loading ? (
          <p className="mt-4 text-sm text-muted-foreground">Checking the authorization request…</p>
        ) : error ? (
          <div className="mt-5 rounded-xl border border-destructive/30 bg-destructive/5 p-4 text-sm text-destructive">
            {error}
          </div>
        ) : details ? (
          <>
            <p className="mt-3 text-sm leading-6 text-muted-foreground">
              <strong className="font-semibold text-foreground">{details.client.name}</strong> is
              requesting permission to connect to your Lumquo account.
            </p>
            <div className="mt-6 rounded-2xl border border-border bg-background/70 p-4">
              <p className="text-xs font-semibold text-foreground">Requested account permissions</p>
              <ul className="mt-3 space-y-3">
                {scopes.map((scope) => (
                  <li key={scope} className="flex items-start gap-2 text-sm text-muted-foreground">
                    <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                    {permissionLabels[scope] || scope}
                  </li>
                ))}
                <li className="flex items-start gap-2 text-sm text-muted-foreground">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                  Read your Lumquo chats, video projects and account overview
                </li>
                <li className="flex items-start gap-2 text-sm text-muted-foreground">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                  Create chats, add messages and send prompts to Lumquo AI after separate action confirmations
                </li>
                <li className="flex items-start gap-2 text-sm text-muted-foreground">
                  <CheckCircle2 className="mt-0.5 size-4 shrink-0 text-primary" />
                  Generate images and animated video projects after separate confirmations; these use your account allowances
                </li>
              </ul>
            </div>
            <p className="mt-4 text-xs leading-5 text-muted-foreground">
              You can revoke this app's access later. Your password and private API keys are never shared.
              Each account's data stays isolated. Content creation and AI-generation tools require their own
              confirmations and may use your normal Lumquo allowances.
            </p>
            <div className="mt-7 grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                disabled={pending !== null}
                onClick={() => void decide("approve")}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground transition-opacity hover:opacity-90 disabled:opacity-50"
              >
                <CheckCircle2 className="size-4" />
                {pending === "approve" ? "Approving…" : "Approve access"}
              </button>
              <button
                type="button"
                disabled={pending !== null}
                onClick={() => void decide("deny")}
                className="inline-flex h-11 items-center justify-center gap-2 rounded-xl border border-border px-4 text-sm font-medium transition-colors hover:bg-accent disabled:opacity-50"
              >
                <XCircle className="size-4" />
                {pending === "deny" ? "Declining…" : "Deny"}
              </button>
            </div>
          </>
        ) : null}
        <p className="mt-8 text-center text-xs text-muted-foreground">
          Secured by Lumquo · You stay in control
        </p>
      </section>
    </main>
  );
}
