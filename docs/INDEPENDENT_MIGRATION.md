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
- Supabase project: `lumquo-ai-independent`
- Supabase project ref: `kmpiqiofyqbdstzonpce`
- Supabase region: `eu-central-1` (Frankfurt)
- Supabase status: `ACTIVE_HEALTHY`
- Vercel project: `lumquo-ai`
- Vercel project ID: `prj_Kb7qZUGSOMqK2JTHR0QlnPBXXiwd`
- Vercel production branch: `migration/independent-platform`
- Vercel Functions default region: `fra1` (Frankfurt), aligned with the independent Supabase region.
- Protected preview URL: `https://lumquo-ai-git-migration-independent-platform-genecrausu-3414.vercel.app`
- Vercel SSO protection is enabled for all deployment targets. No custom domain or DNS cutover has been made. Treat the production-target deployment as protected staging, not an approved public launch.
- The owner has signed into the independent deployment with Google and confirmed that the five restored conversations are visible after refreshing.

## Completed on the migration branch

- Replaced the Lovable Vite preset with explicit TanStack Start, Nitro, React, Tailwind, and TypeScript path plugin configuration.
- Added Vercel framework configuration and deployment documentation.
- Added GitHub Actions CI for lint, tests, and production build. Lint is non-blocking while formatting violations are tracked; tests and build are blocking.
- Replaced the Lovable OAuth wrapper with direct Supabase Google OAuth.
- Configured the owner-controlled Google OAuth client in Google Cloud and the independent Supabase Auth provider. The owner successfully completed Google sign-in in the protected deployment.
- Removed Lovable preview auth storage, auth adapter, and client-only Lovable error telemetry.
- Removed Lovable-only auth, Vite, and AI gateway packages and their runtime call sites.
- Added a server-only OpenRouter adapter for streamed chat and image editing, preserving the existing chat SSE contract, auth checks, quotas, persistence, and private storage behavior.
- Added tests for OpenRouter streaming, missing-key configuration, and rate-limit classification.
- Added `.env.example` and removed the tracked `.env` from this branch.
- Configured Vercel environment variables for Supabase server/browser access and upload hashing. Secret values remain hidden. Stripe and OpenRouter credentials are not configured.
- Added reproducible Supabase SQL migrations under `supabase/migrations/`.
- Added `/api/health` and configured Frankfurt as the default Vercel Function region.
- Restored only the verified owner's public application data to the independent database. Supabase assigned a new Auth UUID to the successful Google login; owner rows were remapped to that authenticated user ID. No direct writes were made to the managed `auth` schema.
- Verified restored counts: 1 profile, 1 owner role, 1 subscription row, 5 threads, 26 messages, 2 video/storyboard records, 0 video scenes, and 0 chat-upload metadata rows. All 26 messages reference a restored thread.
- The owner confirmed the five old conversations are visible in the independent deployment.
- Excluded records with unmatched user IDs. The two owner PNG objects were not restored because their bytes are missing from the supplied archive. The two video records were restored, but their generated video binaries were not present in the archive.
- Detailed sanitized restore findings are in `docs/DATA_RESTORE_INVENTORY.md`.

## Independent Supabase database and security status

The independent Supabase project has the application schema applied and verified:

- Eight public tables: `threads`, `messages`, `subscriptions`, `profiles`, `videos`, `video_scenes`, `user_roles`, and `chat_uploads`.
- Row-level security is enabled on all eight tables.
- Private Storage buckets created and verified: `chat-uploads` (50 MB max; accepted image/video MIME types), `videos` (50 MB max; `video/*`), and `edited-photos` (20 MB max; PNG only).
- RLS policies were tuned to avoid per-row re-evaluation of `auth.uid()`.
- Execute privileges on SECURITY DEFINER helper functions were restricted to `service_role`.
- Supabase security advisor reports one informational `chat_uploads` finding: it intentionally has no client-facing RLS policy because uploads and reads are mediated by server-side service-role operations. The buckets are private.
- Ten applied migration versions are recorded in Supabase and mirrored in the repository under `supabase/migrations/`. A least-privilege grant migration revokes direct table/sequence/function privileges from `anon` and `authenticated` before granting only the operations the app uses. Future public tables/functions must include explicit grants/revokes in their own migrations.

The public application schema and RLS are in place, and the verified owner's application data is restored. Storage binaries are incomplete as described above.

## Authentication restore approach

- The source backup contained one confirmed Auth user and one Google identity. Local read-only extraction verified the owner account metadata and matching Google identity.
- The owner configured the Google OAuth provider in the independent project and signed in successfully.
- Supabase created a new Auth UUID for the new project's user. The owner-matching public rows were remapped to this current authenticated user ID. This avoided unsupported direct writes to managed Auth tables and preserved the verified login.
- The Google login was tested in the app, and the owner confirmed the restored conversations appear.
- Do not import raw Auth tables, sessions, refresh tokens, or audit logs into the independent project.

## AI provider status

- OpenRouter is the selected initial gateway.
- The code has model defaults for chat/video understanding and photo editing, but no OpenRouter API key is configured in Vercel.
- Do not make live model calls or incur inference charges until the owner creates a key, sets a hard spending limit, and explicitly approves enabling paid inference.
- Model availability, modality support, pricing, and data-routing/residency must be checked again before launch.
- No Stripe secret or OpenRouter key is configured in Vercel.
- The Stripe price ID can be overridden through `PREMIUM_PRICE_ID`; the existing default still requires confirmation that it belongs to the owner's Stripe account.
- The restored subscription row has no Stripe customer/subscription identifiers. Do not treat it as proof of a paid Stripe subscription.
- AI video generation is not yet implemented as a durable asynchronous job workflow. Preserve the existing browser storyboard/video editor.

## Remaining work, in order

1. Test the restored chat history more deeply: open individual threads, verify message ordering/content, and test creating a new conversation.
2. Run protected-preview smoke tests for chat streaming, uploads, photo editing, quotas, video/storyboard behavior, and server-side error handling. Paid AI provider calls remain blocked pending explicit approval.
3. Recover the two owner PNG bytes from the original Storage bucket if they are still needed; recover generated video binaries if available.
4. Review the current CI run and resolve any remaining blocking build/test failures; clean up non-blocking lint/formatting issues.
5. Audit runtime environment variables and billing configuration. Keep Stripe in test mode and do not enable real charges without explicit approval.
6. Configure OpenRouter only after explicit approval of the provider key and spending limit.
7. Decide on production OAuth consent-screen readiness, Vercel access protection, and custom-domain/redirect configuration only when preparing an approved launch.
8. Keep the Lovable project intact until the independent system is verified and the owner explicitly approves any cutover.

## Cutover safeguards

- Do not point an unverified deployment at the original Lovable database.
- Do not connect a custom domain or change DNS during initial testing.
- Do not enable public paid AI inference or real Stripe charges without explicit approval.
- Keep the original Lovable project and deployment available for rollback until the independent system is stable and the owner approves cutover.
