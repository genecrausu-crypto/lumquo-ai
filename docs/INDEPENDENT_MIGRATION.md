# Independent migration status

This document tracks the move from Lovable-managed infrastructure to infrastructure controlled by the Lumquo project owner.

## Safety rules

- All migration work stays on `migration/independent-platform`; keep `main` unchanged.
- Do not delete, disconnect, or modify the original Lovable project or its database during migration.
- Never restore into the original Lovable database. The independent Supabase project is the migration target.
- Keep service-role keys, database passwords, OAuth secrets, Stripe secrets, and AI provider keys out of Git and chat.
- Preserve account ownership, chat history, uploads, private buckets, plan enforcement, Stripe verification, photo editing, and the browser-based storyboard/video editor.

## Independent infrastructure

- GitHub repository: `genecrausu-crypto/lumquo-ai`
- Migration branch: `migration/independent-platform`
- Latest verified branch commit before this documentation update: `2a861b31a7cef826449c63603869a418ca98925a`
- Supabase project: `lumquo-ai-independent`
- Supabase project ref: `kmpiqiofyqbdstzonpce`
- Supabase region: `eu-central-1` (Frankfurt)
- Supabase status: `ACTIVE_HEALTHY`
- Vercel project: `lumquo-ai`
- Vercel project ID: `prj_Kb7qZUGSOMqK2JTHR0QlnPBXXiwd`
- Vercel production branch: `migration/independent-platform`
- No Vercel deployment exists yet. This is intentional until the database and runtime configuration are ready.

## Completed on the migration branch

- Replaced the Lovable Vite preset with explicit TanStack Start, Nitro, React, Tailwind, and TypeScript path plugin configuration.
- Added Vercel framework configuration and deployment documentation.
- Added GitHub Actions CI for lint, tests, and production build. Lint is non-blocking while existing formatting violations are tracked; tests and build are blocking.
- Replaced the Lovable OAuth wrapper with direct Supabase Google OAuth. The provider and redirect URLs still need owner-controlled configuration and live testing.
- Removed Lovable preview auth storage, auth adapter, and client-only Lovable error telemetry.
- Removed Lovable-only auth, Vite, and AI gateway packages and their runtime call sites.
- Added a server-only OpenRouter adapter for streamed chat and image editing, preserving the existing chat SSE contract, auth checks, quotas, persistence, and private storage behavior.
- Added tests for OpenRouter streaming, missing-key configuration, and rate-limit classification.
- Added `.env.example` and removed the tracked `.env` from this branch.
- Configured Vercel environment variables for Production, Preview, and Development: Supabase URL, publishable key, service-role key, and `UPLOAD_HASH_SECRET`. Secret values remain hidden.
- Verified the recorded CI run for commit `2a861b31a7cef826449c63603869a418ca98925a` completed successfully.

## Database and backup status

- The independent Supabase project is healthy, but its `public` schema currently has no tables.
- The owner has installed PostgreSQL 19 command-line tools on Windows; `pg_restore --version` reports 19.0.
- The custom-format backup `lumquo-ai_261210.backup` has been located inside the extracted database export archive.
- The backup contents have **not** yet been inspected with `pg_restore --list`, and no restore has been performed.
- Next database step: obtain the backup's full local path and run a read-only archive listing. Then review schema objects and plan a safe restore. Do not blindly restore Supabase-managed `auth` or `storage` internals.
- Auth identities and Storage objects must be reconciled separately; a public-schema dump alone is not a complete migration.

## AI provider status

- OpenRouter is the selected initial gateway.
- The code has model defaults for chat/video understanding and photo editing, but no OpenRouter API key is configured.
- Do not make live model calls or incur inference charges until the owner creates a key, sets a hard spending limit, and explicitly approves enabling paid inference.
- Model availability, modality support, and pricing must be checked again before launch.
- AI video generation is not yet implemented as a durable asynchronous job workflow. The existing browser storyboard/video editor must be preserved.

## Remaining work, in order

1. Inspect and validate the PostgreSQL backup archive; prepare a safe restore plan.
2. Restore and verify the required application schema/data in the independent Supabase project.
3. Reconcile Supabase Auth users/identities and configure the owner-controlled Google OAuth client.
4. Restore private Storage buckets and objects, checking metadata paths and access policies.
5. Audit required runtime environment variables and Stripe configuration; keep billing in test mode until explicitly approved.
6. Configure OpenRouter only after explicit approval of the provider key and spending limit.
7. Deploy a protected Vercel preview and test authentication, SSR, chat streaming, uploads, photo editing, quotas, and billing test flows.
8. Keep the Lovable project intact until the independent deployment is verified and the owner explicitly approves any cutover.

## Cutover safeguards

- Do not point an unverified deployment at the original Lovable database.
- Do not connect a custom domain or change DNS during initial testing.
- Do not enable public paid AI inference or real Stripe charges without explicit approval.
- Keep the original Lovable project and deployment available for rollback until the independent system is stable and verified.
