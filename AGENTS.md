# Lumquo engineering guidance

## Migration safety

- The independent migration work belongs on `migration/independent-platform`. Do not push migration changes to `main` or rewrite published history.
- Keep the existing Lovable deployment and its database untouched until the replacement has been tested and the owner explicitly approves cutover.
- Restore backups only into a disposable test database first. Never experiment against the production database.
- Do not commit credentials, secrets, access tokens, private keys, database passwords, or real local `.env` files.
- Keep privileged database operations and all model-provider calls on the server. Never expose the Supabase service-role key or AI provider keys to browser code.
- Preserve owner-scoped data access, RLS, plan enforcement, private storage, upload allowances, and Stripe subscription verification.

## Application architecture

- Lumquo uses TanStack Start, React, Supabase Auth/Postgres/Storage, and Stripe.
- The `/api/chat` server route validates the user, applies server-controlled plan limits, streams model responses, and persists completed AI SDK messages. Do not move model calls into browser code.
- Premium uses Stripe-hosted Checkout and Customer Portal with server-side subscription verification. Do not add webhooks unless the owner requests them.
- The root page shows a guest chat workspace and opens a new private thread for signed-in users; never replace it with a marketing landing page.
- Always render empty and populated transcripts inside ConversationContent so the AI Elements scrolling container stays mounted.
- Videos are currently drawn in the browser (`animated-draw.ts`, `AnimatedPlayer`) from a script the person writes, saved as scenes in `videos.storyboard`; no AI video model or background job creates these videos. Preserve this feature and do not describe it as AI video generation.
- Use the shared scene duration for playback, saved duration, and studio estimates so scene-based plan limits also enforce the advertised minute limits.
- Video rows are written only by server code with the admin client after plan checks; users have read/delete access only, so limits cannot be bypassed.
- Owner and plan access is read in server code through `getAccess` (`src/lib/access.server.ts`) from `user_roles` and `subscriptions`; never decide the owner from an email or client state.
- Chat uploads are reserved by `prepareUpload`, which records each file in `chat_uploads` (server-only table, private `chat-uploads` bucket) before returning a one-time upload link, so allowances are counted on the server by account, device cookie and hashed network.
- `/api/chat` only passes files it finds in `chat_uploads` for that user and thread, and reopens earlier files via `pickRevisitable` only while the allowance has room; never trust file parts in saved messages on their own.
- Messages containing a video are answered by the video-capable Gemini chat model and re-emitted as `response.output_text.delta` events; all other chat stays on the existing Responses model until the independent provider adapter is implemented.
- Video links use exact approved hosts and canonical paths; fixed oEmbed endpoints never follow redirects. Only supported YouTube links become video input; other sites are explicitly metadata-only to avoid invented viewing claims.
- Check raw scripts, headings and editor overlays with shared content rules before parsing or export so truncation does not bypass restrictions.
- The editor imports owner-scoped saved storyboards as drawn clips, rendered with drawScene and exported locally; no AI generation or persistent edit replaces the original video.
- Chat photo edits currently use the server-side image-edit gateway surface; save outputs in private storage referenced by messages and verify ownership before signing downloads. Follow-up edits remain tied to the original upload allowance.

## Database and schema

- Inspect the existing schema, migrations, constraints, indexes, functions, triggers, and RLS policies before changing the database.
- Do not assume generated Drizzle metadata is the source of truth.
- Any schema change must include a migration and a rollback/verification plan. Do not apply it to production during migration testing.
- Treat Auth identities and Storage objects as separate migration work; a public-schema database dump alone is not a complete migration.

## Quality gates

- Run lint, unit tests, and a production build after code changes when the environment permits.
- Add regression tests for authentication, owner isolation, quotas, streaming, uploads, image editing, storyboard persistence, and billing.
- Report any checks that could not be run; do not claim a build or deployment succeeded without evidence.
