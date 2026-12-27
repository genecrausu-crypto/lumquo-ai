# Independent hosting decision

## Candidate: Vercel + Supabase

The current application is TanStack Start with an explicit Vite configuration using the TanStack Start, Nitro, React, Tailwind, and TypeScript path plugins. The Lovable-specific Vite preset has been removed. TanStack Start is deployed through Nitro; a separate frontend rewrite is not required.

The planned deployment path is:

1. Confirm the existing custom server entry and Nitro output work in Vercel's Node.js function runtime.
2. Keep the GitHub Actions production build and unit tests passing with dummy public Supabase configuration.
3. Use the separate Vercel project with `migration/independent-platform` as its production branch during staging.
4. Keep Preview/Development credentials pointed only at the independent Supabase project.
5. Deploy a protected preview only after Auth/data restoration and required runtime configuration are ready.
6. Verify SSR, server functions, streaming chat, file uploads, auth redirects, and Stripe test flows before any production cutover.

A free Vercel hostname can be used for a staging deployment. Before using a free plan for a public commercial service, verify the provider's current plan terms and usage limits. Do not upgrade or add paid services without the owner's approval.

## Runtime considerations

- The app currently reads server secrets from `process.env`, which aligns with a Node.js server runtime.
- The current custom server entry exposes a Fetch-style handler. It must be verified with the Vercel/Nitro output; do not assume the adapter is correct just because the project builds.
- Vercel Functions are configured to run in Frankfurt (`fra1`) to keep server-side requests close to the independent Supabase project in `eu-central-1`.
- Use the protected `/api/health` endpoint to confirm the deployed server can reach the independent Supabase database; it returns only a generic status and never exposes provider errors or secrets.
- Streaming responses must remain unbuffered and must be tested with a real deployed function.
- Supabase remains a separate service. Its free-tier inactivity behavior and database/storage quotas must be considered before promising uninterrupted production availability.
- Long-running AI video generation will need a durable job/worker service and cannot be implemented safely as a long synchronous request.

## Environment variables

Configure these in the hosting dashboard, not in Git:

| Variable | Exposure |
| --- | --- |
| `VITE_SUPABASE_URL` | Browser-visible |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Browser-visible publishable key |
| `SUPABASE_URL` | Server |
| `SUPABASE_PUBLISHABLE_KEY` | Server |
| `SUPABASE_SERVICE_ROLE_KEY` | Server only; privileged |
| `UPLOAD_HASH_SECRET` | Server only |
| `STRIPE_SECRET_KEY` | Server only; only when billing is enabled |
| `OPENROUTER_API_KEY` | Server only; never expose to the browser |
| `OPENROUTER_CHAT_MODEL` | Server model slug for text and image understanding |
| `OPENROUTER_VIDEO_MODEL` | Server model slug explicitly supporting video input |
| `OPENROUTER_IMAGE_MODEL` | Server model slug supporting reference-image editing |
| `PREMIUM_PRICE_ID` | Optional server override; otherwise the existing price ID in `src/lib/plans.ts` is used |

`SUPABASE_DB_URL` is optional and should be used only for local Drizzle/database tooling; never expose it to the browser. The Google OAuth client secret and all AI provider keys must be stored as server-side encrypted secrets once those integrations are configured. The current Stripe product/price identifiers still need to be verified against an owner-controlled Stripe account before billing is enabled.

## Deployment safeguards

- Use the independent Supabase project for all migration deployments. Vercel SSO protection currently covers all deployment targets, including the production alias; the project reports `live: false` and no custom domain or DNS cutover has occurred. Treat any production-target deployment as protected staging until the owner approves launch.
- Never point an unverified preview deployment at the live Lovable database.
- Do not connect a production domain or change DNS during initial testing.
- Keep production and preview secrets separate.
- Keep the Lovable deployment intact until the owner approves cutover.

## Supabase Google sign-in setup

The migration branch now calls Supabase Auth directly for Google sign-in; it no longer uses Lovable's OAuth broker or editor preview session storage.

When the independent Supabase project is ready:

1. In Google Cloud Console → Google Auth Platform → Clients, create an OAuth client of type **Web application** under an account you control.
2. Add the current stable Vercel branch URL `https://lumquo-ai-git-migration-independent-platform-genecrausu-3414.vercel.app` under **Authorized JavaScript origins**. Add `http://localhost:3000` only if you will test locally; remove it from the production client if it is not needed.
3. Add this exact URL under **Authorized redirect URIs**: `https://kmpiqiofyqbdstzonpce.supabase.co/auth/v1/callback`. This is the Supabase Auth callback, not the Lumquo site URL.
4. Copy the Google **Client ID** and **Client secret**. In Supabase → Authentication → Providers → Google, enable Google and enter both values. Keep the secret in Supabase only; never put it in Git, a `VITE_` variable, or chat.
5. In Supabase → Authentication → URL Configuration, set the **Site URL** to `https://lumquo-ai-git-migration-independent-platform-genecrausu-3414.vercel.app`.
6. Add `https://lumquo-ai-git-migration-independent-platform-genecrausu-3414.vercel.app/` to the **Redirect URLs** allowlist. The app uses `window.location.origin + "/"` as its OAuth `redirectTo`, so add other preview origins only when testing those exact URLs. Before launch, replace the Site URL and allowlist entry with the approved custom domain.
7. Do not configure production OAuth against the old Lovable site. The Google client and Supabase provider must both belong to the owner's accounts.

The app currently uses the browser Supabase client with the standard browser OAuth redirect flow and persistent browser session storage. The existing server-function middleware attaches the user's access token to protected requests; server middleware validates it with Supabase before exposing the user ID and claims.

This migration does not copy existing Supabase Auth users or Google identities. Auth-user continuity must be verified separately during the database migration; do not assume that a public-schema database restore preserves Auth identities or existing browser sessions.


## AI provider decision

OpenRouter is the selected initial AI gateway for Lumquo. It provides one server-side API key and a common API surface for text, multimodal inputs, image generation/editing, and video generation. This keeps the first integration manageable while allowing provider/model selection to evolve by capability.

The integration must remain modular: video understanding, image editing, and long-running video generation may use different model slugs or dedicated provider adapters when compatibility or reliability requires it. Do not assume every model supports every modality; check model capabilities and endpoint-specific parameters before enabling a feature.

No OpenRouter key or model has been provisioned yet. Do not make live model calls or incur inference charges until the owner configures the key and approves the model choices and spend limits. Free model availability is not a guarantee of stable capacity or free image/video generation.


## OpenRouter endpoint plan

Use the OpenRouter base URL `https://openrouter.ai/api/v1` with the server-only `OPENROUTER_API_KEY`.

- Text chat and image understanding: use a streaming-compatible chat or Responses API model selected from the current catalog. Preserve the app's client-facing SSE event names.
- Video understanding: use a model explicitly listed with video input support. OpenRouter documents video input on both `/chat/completions` (with a `video_url` content part) and `/responses` (with an `input_video` content part); URL support varies by provider. Never treat video-generation support as proof of video-understanding support.
- Photo editing: use `POST /images` with a model that supports reference-image input, passing the source photo as an `input_references` image URL or data URL. Fetch the resulting image immediately and store it in the private Supabase edited-photo bucket; do not rely on temporary hosted URLs for permanent user content.
- AI video generation: when implemented, use the asynchronous `/videos` job API and a durable job/worker design rather than a long synchronous chat request.

Before enabling each route, discover the current model catalog and supported parameters, compare actual endpoint prices, and set hard provider-side spending limits. A model slug in this document is not a permanent guarantee of capability or price.


OpenRouter is configured through the server-only environment variables above. Select model slugs from the live OpenRouter catalog and confirm each model's supported input/output modalities, endpoint compatibility, and price before enabling it. Set an OpenRouter API-key spending limit in the OpenRouter dashboard. Never use a browser-visible `VITE_OPENROUTER_*` variable.


## Initial model defaults

The current starting choices are:

| Capability | Model | Intended use |
| --- | --- | --- |
| Standard chat and video understanding | `meta/muse-glimmer-1.5` | Text chat plus image/video input understanding |
| Photo editing | `meta/muse-image-2` | Reference-image editing through the Images API |

Muse Glimmer 1.5 accepts text, image, and video input. Muse Image 2 accepts reference images for image editing. These are starting defaults, not permanent commitments: re-check model availability, quality, provider reliability, supported regions, endpoint compatibility, and live pricing before production launch. Do not treat prices copied into project documentation as authoritative; verify the current model and modality-specific rates in the OpenRouter catalog and usage dashboard. Premium currently uses the same chat model with the app's higher reasoning effort and output-token allowance; a more expensive premium-only model should be added only after the subscription economics and usage caps are reviewed.

For an optional higher-capability chat model, OpenRouter currently lists GPT-6.3 Astra as `openai/gpt-6.3-astra`; set `OPENROUTER_CHAT_MODEL=openai/gpt-6.3-astra` only after configuring an OpenRouter key, setting a hard spend cap, and approving the higher per-token cost. This is a reasoning/chat model, not a video renderer or text-to-speech engine. Keep it as an optional selectable chat model rather than making it the default for every request. The current Video studio's script-to-video path is a local canvas animation and uses the browser's SpeechSynthesis voice; it does not call an AI video or neural speech-generation provider. A cinematic AI-video workflow needs a separate asynchronous video-generation provider, and natural narration needs a dedicated TTS provider.

Frankfurt hosting for Vercel and Supabase does not guarantee that AI requests are processed in the EU. The current Muse Image 2 listing was not available through OpenRouter's EU in-region routing when checked; verify routing and data-residency requirements again before sending private user images or conversations to a provider. Keep an account-level and per-key spending cap in OpenRouter, then verify actual request costs in usage records.
