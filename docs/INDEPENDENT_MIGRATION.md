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
- Migration work is isolated on `migration/independent-platform`; see the branch history for the current head.
- Supabase project: `lumquo-ai-independent`
- Supabase project ref: `kmpiqiofyqbdstzonpce`
- Supabase region: `eu-central-1` (Frankfurt)
- Supabase status: `ACTIVE_HEALTHY`
- Vercel project: `lumquo-ai`
- Vercel project ID: `prj_Kb7qZUGSOMqK2JTHR0QlnPBXXiwd`
- Vercel production branch: `migration/independent-platform`
- Vercel Functions default region: `fra1` (Frankfurt), aligned with the independent Supabase region.
- The latest protected preview deployment for commit `a70a65bbef1334080c85d00c04ff96d64174d8e4` is READY in `fra1` at `https://lumquo-ai-git-migration-independent-platform-genecrausu-3414.vercel.app`; it includes `/api/health`. It remains SSO-protected. The health endpoint could not be independently reached through the available external browser check, so do not claim a fresh runtime smoke test.
- A Vercel deployment exists with `target: production` from the earlier migration commit `9893f7a2d142e126f0eca8d676220deb32181424`; newer migration commits are generating preview deployments. The project currently reports `live: false`.
- Vercel SSO protection is now set to `all` deployment targets, including the production alias. No custom domain or DNS cutover has been made. Treat the production-target deployment as a protected staging artifact, not an approved launch.

## Completed on the migration branch

- Replaced the Lovable Vite preset with explicit TanStack Start, Nitro, React, Tailwind, and TypeScript path plugin configuration.
- Added Vercel framework configuration and deployment documentation.
- Added GitHub Actions CI for lint, tests, and production build. Lint is non-blocking while formatting violations are tracked; tests and build are blocking.
- Replaced the Lovable OAuth wrapper with direct Supabase Google OAuth. The provider and redirect URLs still need owner-controlled configuration and live testing.
- Removed Lovable preview auth storage, auth adapter, and client-only Lovable error telemetry.
- Removed Lovable-only auth, Vite, and AI gateway packages and their runtime call sites.
- Added a server-only OpenRouter adapter for streamed chat and image editing, preserving the existing chat SSE contract, auth checks, quotas, persistence, and private storage behavior.
- Added tests for OpenRouter streaming, missing-key configuration, and rate-limit classification.
- Added `.env.example` and removed the tracked `.env` from this branch.
- Configured six Vercel environment variables for Production, Preview, and Development: Supabase URL/publishable key for server and browser, service-role key, and `UPLOAD_HASH_SECRET`. Secret values remain hidden. Stripe and OpenRouter credentials are not configured.
- Added reproducible Supabase SQL migrations under `supabase/migrations/`.
- Latest verified CI run 81 for commit `a70a65bbef1334080c85d00c04ff96d64174d8e4`: production build and unit tests passed. The explicitly non-blocking lint job failed; formatting cleanup remains outstanding. Build and tests are the required blocking checks.

## Independent Supabase database status

The independent Supabase project now has the application schema applied and verified:

- Eight public tables: `threads`, `messages`, `subscriptions`, `profiles`, `videos`, `video_scenes`, `user_roles`, and `chat_uploads`.
- Row-level security is enabled on all eight tables.
- Private Storage buckets created and verified: `chat-uploads` (50 MB max; accepted image/video MIME types), `videos` (50 MB max; `video/*`), and `edited-photos` (20 MB max; PNG only; used by the independent photo-edit flow).
- RLS policies were tuned to avoid per-row re-evaluation of `auth.uid()`.
- Execute privileges on the SECURITY DEFINER helper functions were restricted to `service_role`.
- Supabase security advisor now reports only the informational `chat_uploads` finding: it intentionally has no client-facing RLS policy because uploads and reads are mediated by server-side service-role operations. The buckets are private.
- Ten applied migration versions are recorded in Supabase and mirrored in the repository under `supabase/migrations/`. A least-privilege grant migration now revokes all direct table/sequence/function privileges from `anon` and `authenticated` before granting only the operations the app actually uses. Verification confirms `anon` has no table access, `chat_uploads` remains service-role-only, and each authenticated table grant matches its current app access path. Supabase-managed default privileges could not be changed through the migration role, so future public tables/functions must include explicit grants/revokes in their own migrations.

The schema is still empty of user data. No database rows, Auth users, identities, or Storage objects have been restored. The verified export inventory is documented in `docs/DATA_RESTORE_INVENTORY.md`: the latest CSVs contain 5 owner threads and 26 owner messages, plus records with unmatched user IDs that must not be assigned to the owner. The two owner PNG objects have metadata but their bytes are missing from the supplied storage archive.

## Database backup and data migration

- The custom-format backup `lumquo-ai_261210.backup` has been located inside the uploaded archive and extracted for inspection in the working environment.
- The owner successfully ran `pg_restore --list` locally and confirmed the archive contains `TABLE DATA auth.users` and `TABLE DATA auth.identities`.
- A local, read-only extraction of only those two tables produced a 3,064-byte SQL file. The owner verified that the original email is present, its user row is email-confirmed, and exactly one Google identity row matches that same user ID.
- This confirms the backup contains the original user and linked Google identity records. It does not yet prove every field needed for a safe import or guarantee that importing the raw Auth rows into a different Supabase Auth version is supported.
- No data restore has been performed. Do not blindly restore Supabase-managed `auth` or `storage` internals, sessions, refresh tokens, or audit logs.
- Preferred next step is a controlled Auth Admin/API-based reconstruction preserving the original user UUID, followed by Google OAuth sign-in and verification of the linked provider identity. Only then restore owner-matching public application rows. The new project was checked and remains empty (zero Auth users, identities, or application rows).

## AI provider status

- OpenRouter is the selected initial gateway.
- The code has model defaults for chat/video understanding and photo editing, but no OpenRouter API key is configured in Vercel.
- Do not make live model calls or incur inference charges until the owner creates a key, sets a hard spending limit, and explicitly approves enabling paid inference.
- Model availability, modality support, and pricing must be checked again before launch.
- No Stripe secret or OpenRouter key is configured in Vercel. Google OAuth provider credentials and redirect settings are not configured yet.
- The Stripe price ID can now be overridden through `PREMIUM_PRICE_ID`; the existing default still requires confirmation that it belongs to the owner's Stripe account.
- AI video generation is not yet implemented as a durable asynchronous job workflow. The existing browser storyboard/video editor must be preserved.

## Remaining work, in order

1. Configure the owner-controlled Google OAuth client in Google Cloud and the independent Supabase Auth provider; keep the client secret inside the dashboard only.
2. Reconstruct the original Auth user through the supported Auth Admin API with the original UUID, then sign in through Google OAuth and verify the resulting identity provider ID matches the backup.
3. Restore and verify owner-matching application data in the independent Supabase project, preserving row ownership and references; exclude unmatched records unless their real owners are recovered.
4. Recover the two owner PNG object bytes missing from the supplied archive, then restore only verified private Storage objects and reconcile metadata paths and access policies.
5. Audit required runtime environment variables and Stripe configuration; keep billing in test mode until explicitly approved.
6. Configure OpenRouter only after explicit approval of the provider key and spending limit.
7. Deploy a protected Vercel preview and test authentication, SSR, chat streaming, uploads, photo editing, quotas, and billing test flows.
8. Keep the Lovable project intact until the independent deployment is verified and the owner explicitly approves any cutover.

## Cutover safeguards

- Do not point an unverified deployment at the original Lovable database.
- Do not connect a custom domain or change DNS during initial testing.
- Do not enable public paid AI inference or real Stripe charges without explicit approval.
- Keep the original Lovable project and deployment available for rollback until the independent system is stable and verified.
