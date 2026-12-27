import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const SUPABASE_URL = "https://kmpiqiofyqbdstzonpce.supabase.co";
const SUPABASE_PUBLISHABLE_KEY = "sb_publishable_WvMtqVp4x4ruWge9Mitw5g_MM-LZjiZ";

Deno.serve((request: Request) => {
  if (request.method !== "GET") {
    return new Response("Method not allowed", { status: 405, headers: { Allow: "GET" } });
  }

  const nonce = crypto.randomUUID().replaceAll("-", "");
  const html = `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta name="color-scheme" content="dark light">
<title>Connect to Lumquo</title>
<style>
:root{color-scheme:dark;--bg:#090d18;--card:#111827;--line:#263247;--muted:#9aa8bd;--text:#f4f7ff;--blue:#2785ff}
*{box-sizing:border-box}body{margin:0;min-height:100vh;display:grid;place-items:center;padding:24px;background:radial-gradient(ellipse at 50% 0%,#15315b 0%,var(--bg) 58%);color:var(--text);font:15px/1.6 Inter,ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif}
main{width:min(100%,480px);padding:34px;border:1px solid var(--line);border-radius:24px;background:rgba(17,24,39,.94);box-shadow:0 24px 80px #0008}
.brand{font-size:20px;font-weight:750;letter-spacing:-.04em}.brand span{color:var(--blue)}.mark{display:grid;place-items:center;width:52px;height:52px;margin-top:34px;border-radius:17px;background:#2785ff20;color:#69aaff;font-size:25px}
.eyebrow{margin:22px 0 4px;color:#70adff;font-size:11px;font-weight:750;letter-spacing:.16em;text-transform:uppercase}
h1{margin:0;font-size:30px;line-height:1.2;letter-spacing:-.04em}p{color:var(--muted)}.client{color:var(--text);font-weight:700}
.panel{margin:22px 0;padding:17px;border:1px solid var(--line);border-radius:16px;background:#0b1220}.panel strong{font-size:13px}.perm{display:flex;gap:10px;margin-top:12px;color:#c2cee0;font-size:13px}.check{color:#61a5ff}
button{width:100%;min-height:46px;border:0;border-radius:12px;background:var(--blue);color:white;font-weight:700;cursor:pointer;margin-top:12px}button.secondary{border:1px solid var(--line);background:transparent;color:var(--text)}button:disabled{opacity:.55;cursor:wait}
.small{font-size:12px;line-height:1.6}.error{padding:12px;border:1px solid #8e3d4b;border-radius:12px;background:#421d2a;color:#ffc6d0}
footer{margin-top:24px;text-align:center;color:#718096;font-size:11px}
</style>
</head>
<body>
<main>
  <div class="brand">Lumquo<span>.</span></div>
  <div class="mark">✦</div>
  <div class="eyebrow">Secure connection</div>
  <h1>Connect to Lumquo</h1>
  <div id="app"><p>Checking the authorization request…</p></div>
  <footer>Secured by Lumquo · You stay in control</footer>
</main>
<script type="module" nonce="${nonce}">
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
const supabase = createClient("${SUPABASE_URL}", "${SUPABASE_PUBLISHABLE_KEY}", {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});
const root = document.getElementById("app");
const id = new URLSearchParams(location.search).get("authorization_id");
const friendly = {
  openid: "Confirm your Lumquo account identity",
  email: "View your account email address",
  profile: "View your basic profile information"
};
function paragraph(text, className = "") {
  const node = document.createElement("p");
  node.textContent = text;
  if (className) node.className = className;
  return node;
}
function button(text, onClick, secondary = false) {
  const node = document.createElement("button");
  node.textContent = text;
  if (secondary) node.className = "secondary";
  node.addEventListener("click", onClick);
  return node;
}
function showError(message) {
  root.replaceChildren(paragraph(message, "error"));
}
async function signIn() {
  const signInButton = root.querySelector("button");
  if (signInButton) signInButton.disabled = true;
  const { error } = await supabase.auth.signInWithOAuth({
    provider: "google",
    options: { redirectTo: location.href }
  });
  if (error) showError("Google sign-in could not start. Please close this page and try connecting again.");
}
async function decide(approve, approveButton, denyButton) {
  approveButton.disabled = true;
  denyButton.disabled = true;
  const result = approve
    ? await supabase.auth.oauth.approveAuthorization(id)
    : await supabase.auth.oauth.denyAuthorization(id);
  if (result.error || !result.data?.redirect_url) {
    showError(result.error?.message || "Your decision could not be completed. Please try again.");
    return;
  }
  location.assign(result.data.redirect_url);
}
async function start() {
  if (!id) {
    showError("This authorization request is missing its ID. Return to ChatGPT and try again.");
    return;
  }
  const { data: sessionData, error: sessionError } = await supabase.auth.getSession();
  if (sessionError) {
    showError("Could not check your Lumquo sign-in. Please refresh this page.");
    return;
  }
  if (!sessionData.session) {
    root.replaceChildren(
      paragraph("Sign in to your Lumquo account to review this connection request."),
      button("Continue with Google", signIn)
    );
    return;
  }
  const { data, error } = await supabase.auth.oauth.getAuthorizationDetails(id);
  if (error || !data) {
    showError(error?.message || "This authorization request is invalid or has expired.");
    return;
  }
  if (!("authorization_id" in data) && "redirect_url" in data) {
    location.assign(data.redirect_url);
    return;
  }
  const clientName = data.client?.name || "An external app";
  const intro = document.createElement("p");
  intro.append("The app ");
  const name = document.createElement("strong");
  name.className = "client";
  name.textContent = clientName;
  intro.append(name, " is requesting access to your Lumquo account.");
  const panel = document.createElement("section");
  panel.className = "panel";
  const heading = document.createElement("strong");
  heading.textContent = "What this app can access";
  panel.append(heading);
  const scopes = (data.scope || "").split(" ").filter(Boolean);
  for (const scope of scopes) {
    const item = document.createElement("div");
    item.className = "perm";
    const icon = document.createElement("span");
    icon.className = "check";
    icon.textContent = "✓";
    const label = document.createElement("span");
    label.textContent = friendly[scope] || scope;
    item.append(icon, label);
    panel.append(item);
  }
  for (const permission of [
    "Read your saved Lumquo conversations and their messages",
    "Read metadata for your Lumquo video projects",
    "Identify the Lumquo account you connected"
  ]) {
    const item = document.createElement("div");
    item.className = "perm";
    const icon = document.createElement("span");
    icon.className = "check";
    icon.textContent = "✓";
    const label = document.createElement("span");
    label.textContent = permission;
    item.append(icon, label);
    panel.append(item);
  }
  const note = paragraph("This connection is read-only for now. Your password, payment details, private API keys and storage files are not shared. You can revoke access later from your account settings.", "small");
  const approveButton = button("Approve access", () => void decide(true, approveButton, denyButton));
  const denyButton = button("Deny", () => void decide(false, approveButton, denyButton), true);
  root.replaceChildren(intro, panel, note, approveButton, denyButton);
}
start().catch(() => showError("Something went wrong while preparing this connection."));
</script>
</body>
</html>`;

  return new Response(html, {
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store, max-age=0",
      "Content-Security-Policy": `default-src 'none'; script-src 'nonce-${nonce}' https://esm.sh https://*.esm.sh; style-src 'unsafe-inline'; connect-src 'self' https://kmpiqiofyqbdstzonpce.supabase.co https://*.supabase.co https://accounts.google.com; img-src 'self' data:; base-uri 'none'; frame-ancestors 'none'; form-action 'self'`,
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    },
  });
});
