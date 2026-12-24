# Independent migration plan

This document tracks the move from Lovable-managed infrastructure to infrastructure controlled by the Lumquo project owner.

## Safety rules

- Work on `migration/independent-platform`; do not commit migration work to `main`.
- Do not delete, disconnect, or modify the live Lovable project during migration.
- Do not overwrite or import into the existing production database during testing.
- Restore PostgreSQL backups into a disposable project first; verify schema, rows, functions, triggers, RLS policies, and storage separately.
- Never commit API keys, OAuth client secrets, service-role keys, database passwords, or Stripe secrets.
- Keep all model calls and privileged database operations on the server.
- Preserve existing chat history, account ownership, uploads, private buckets, plan enforcement, Stripe verification, photo editing, and the browser-based storyboard/video editor.

## Repository audit (initial)

The application is a TanStack Start + React application using Supabase JS, Stripe, Drizzle tooling, and Vitest.

Confirmed Lovable-specific dependencies and surfaces:

- `@lovable.dev/cloud-auth-js` and `src/integrations/lovable/index.ts` provide the current OAuth sign-in flow.
- `src/components/auth-buttons.tsx` exposes Google and Lovable sign-in.
- `@lovable.dev/ai-gateway` is used by `src/routes/api/chat.ts` and `src/lib/photo-edits.server.ts`.
- `@lovable.dev/vite-tanstack-config` currently supplies the Vite/TanStack/Nitro setup in `vite.config.ts`.
- `src/integrations/supabase/previewAuthStorage.ts` contains Lovable preview/editor session-broker behavior.
- Supabase clients read environment variables for the URL, publishable key, and service-role key. The current source still includes Lovable-specific error text and preview compatibility.
- `AGENTS.md` contains a Lovable-managed section instructing contributors not to edit migrations and to keep the Lovable gateway. Those instructions must be replaced as part of the independent transition, not followed as permanent architecture rules.
- Stripe Checkout and Customer Portal are already implemented; subscription status is checked server-side.
- Existing video creation is a browser-based storyboard/drawing workflow, not an AI video generation backend. Preserve it.
- Uploads use a private Supabase Storage bucket, signed URLs, server-side reservations, and account/device/network limits.

## Target independent foundation

- Web hosting: Vercel or another supported Node/serverless host after verifying the TanStack Start adapter. Use a free deployment for non-commercial testing where the provider's terms permit it.
- Data/auth/storage: a new owner-controlled Supabase project.
- Authentication: Supabase Auth OAuth configured with an owner-controlled Google OAuth client; retain account IDs where feasible and plan identity migration explicitly.
- AI: a server-only provider adapter/gateway with provider-specific keys stored in deployment secrets. Keep model selection, usage measurement, quotas, and later credit accounting server-side.
- Payments: retain Stripe Checkout/Customer Portal and verify all subscription state server-side.
- Background generation: add a durable job/worker design for long-running video/image tasks when those features are implemented. Do not rely on a beta queue as the only critical execution path.

## Required configuration names

Set values only in the hosting provider's encrypted environment-variable settings; never put real values in this file or in Git:

- `SUPABASE_URL`
- `SUPABASE_PUBLISHABLE_KEY`
- `SUPABASE_SERVICE_ROLE_KEY` (server only)
- `UPLOAD_HASH_SECRET`
- `STRIPE_SECRET_KEY` (only when enabling billing)
- AI provider keys (server only; exact names selected when the gateway is implemented)

Also configure the Google OAuth client, Supabase redirect URLs, production site URL, and Stripe return URLs in their respective dashboards.

## Migration sequence and acceptance checks

### 1. Infrastructure and backup validation
- Create a separate Supabase project for migration/testing.
- Inspect the custom-format PostgreSQL archive with `pg_restore --list`.
- Restore into a disposable database, never production.
- Compare schema objects, constraints, indexes, functions, triggers, RLS policies, and row counts with the exports.
- Reconcile Supabase Auth identities and Storage objects separately; a public-schema dump alone is not a complete account/storage migration.
- Verify private bucket policies and file paths.

### 2. Remove Lovable runtime dependencies
- Replace the Lovable OAuth wrapper with direct Supabase Auth OAuth.
- Replace Lovable AI gateway calls with a server-only provider adapter while preserving streaming event contracts.
- Replace the Lovable Vite preset with explicit, tested TanStack Start, React, Tailwind, path-alias, and Nitro configuration.
- Remove preview/editor session brokering when the independent login flow is verified.
- Update environment validation and deployment documentation.

### 3. Functional regression tests
- Google sign-in, callback, sign-out, session refresh, and protected routes.
- Private threads/messages and cross-account isolation.
- Owner role and plan enforcement.
- Chat streaming, history persistence, and attachments.
- Upload limits, signed links, and private storage access.
- Photo editing and saved edited-photo access.
- Browser storyboard creation, playback, save/load, and export.
- Stripe checkout/portal and server-side subscription refresh.
- Existing unit tests, lint, production build, and deployed smoke tests.

### 4. Cutover
- Deploy a staging instance first.
- Complete data and account migration with a documented rollback plan.
- Verify the new deployment and backups.
- Only after explicit owner approval, switch the public domain/traffic.
- Keep Lovable intact until the new deployment has been stable and verified.

## Current blockers

- The owner-controlled Supabase project and its credentials have not yet been provisioned.
- The owner-controlled Google OAuth client has not yet been configured.
- The backup has not yet been proven restorable by an actual test restore.
- The current production deployment adapter and environment have not yet been tested outside Lovable.
- No AI provider credentials have been provisioned for the independent gateway.

These are setup/verification gates, not reasons to recreate the application from scratch.

## Progress update — 24 December 2026

### Completed in the independent branch

- Replaced the Lovable Vite/TanStack preset with the standard TanStack Start + Nitro + React + Tailwind + tsconfig-paths plugin setup.
- Added explicit Vercel TanStack Start framework detection.
- Added GitHub Actions checks. The production build and unit tests passed on commit `4b6630cdb1c7fe91dcdb3df7d0010db7c546e6ed`; the lint job still reports pre-existing formatting violations and is non-blocking during migration.
- Replaced the Lovable OAuth wrapper with direct Supabase Google OAuth.
- Removed the Lovable preview auth-storage broker, Lovable auth adapter, and Lovable-only client error telemetry.
- Removed the Lovable auth package and Lovable Vite preset from the manifest and lockfile. The remaining `@lovable.dev/ai-gateway` dependency is still used by chat and photo editing and is not yet replaced.
- Updated the deployment notes with the required independent Supabase Google OAuth setup.

### Still required before independent sign-in works

- Create or designate the independent Supabase project.
- Configure its Google OAuth provider with an owner-controlled Google OAuth client.
- Set the independent project's Site URL and redirect allowlist.
- Provision the public and server-only Supabase environment variables in the independent host.
- Test a real sign-in, session persistence, protected server functions, owner isolation, and sign-out on the deployed preview.

### Next major engineering task: remove the Lovable AI gateway

Current gateway usage is limited to:
- Chat text and image-input responses in `src/routes/api/chat.ts`.
- Video-input chat responses in the same route.
- Photo editing in `src/lib/photo-edits.server.ts`.

The existing client expects a small SSE event contract (`response.output_text.delta`, `lumquo.photo`, `vela.error`, and `vela.completed`). Preserve that contract while replacing the server-side gateway implementation. The replacement must explicitly handle image input, video input, aborts, rate limits, provider errors, and photo-edit outputs. Do not silently downgrade video analysis or claim a video was viewed if the chosen provider cannot process it.

No AI provider or API key has been selected for the independent deployment yet. Do not enable billable model calls until the owner selects a provider and configures its server-side key.



### AI gateway decision — 24 December 2026

- Selected OpenRouter as the initial server-side AI gateway.
- Keep the provider adapter modular so specialist direct-provider integrations can be added when required.
- Before implementation is enabled, verify the chosen model's supported input modalities, endpoint parameters, streaming behavior, and current price.
- Preserve the existing chat SSE contract and all auth, quota, attachment, and persistence checks.
- Do not provision a key, run paid inference, or enable public model calls until the owner has configured credentials and approved spending limits.


### OpenRouter implementation notes

- The unified provider choice is now documented with modality-specific endpoint boundaries.
- Text/image understanding and video understanding are separate model-capability decisions.
- Photo edits should use the dedicated Image API with reference inputs, not assume a chat-completions model can edit images.
- AI video generation is asynchronous and must be designed as a job workflow.
- Current model slugs, provider endpoints, supported parameters, and prices must be checked at implementation/enablement time; no fixed model slug has been approved.


### OpenRouter integration progress — 24 December 2026

- Added a server-only OpenRouter adapter for streamed chat completions and the dedicated Image API.
- Replaced both Lovable gateway call sites: ordinary/video chat and photo editing.
- Preserved the existing Lumquo SSE event names, Supabase persistence, owner checks, plan quotas, signed upload URLs, and private edited-photo storage.
- Removed `@lovable.dev/ai-gateway` from the package manifest and Bun lockfile, and removed its generated model declarations.
- Added tests for streaming deltas, missing API-key configuration, and rate-limit classification.
- Initial model defaults: `meta/muse-glimmer-1.5` for text/video understanding and `meta/muse-image-2` for photo editing. Re-evaluate pricing, quality and availability before production.
- CI on commit `c5c82eb635c46f06a6e62ae835443791899277f3` passed unit tests and production build. Lint remains non-blocking because of the pre-existing formatting baseline.
- Live inference remains disabled until the owner creates an OpenRouter API key, sets a spending limit, and adds the key to the independent hosting environment.
