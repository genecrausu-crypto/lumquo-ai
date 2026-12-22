<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Application architecture

- Lumquo uses TanStack Start with Lovable Cloud authentication and owner-scoped chat, profile, and subscription tables so saved conversations remain private across devices.
- The `/api/chat` server route validates the user, applies server-controlled plan limits, streams Lovable AI events, and persists completed AI SDK messages; do not move model calls into browser code.
- Premium uses Stripe-hosted Checkout and Customer Portal with direct Stripe subscription verification on page load and periodic refresh; do not add webhooks unless the user requests them.

- The root page shows a guest chat workspace and opens a new private thread for signed-in users; never replace it with a marketing landing page.
- Always render empty and populated transcripts inside ConversationContent so the AI Elements scrolling container stays mounted.
- Videos are drawn in the browser (`animated-draw.ts`, `AnimatedPlayer`) from a script the person writes, saved as scenes in `videos.storyboard`; no AI video model or background job creates video, so making one costs nothing. Do not reintroduce paid video generation unless the user asks.
- Use the shared scene duration for playback, saved duration, and studio estimates so scene-based plan limits also enforce the advertised minute limits.
- Video rows are written only by server code with the admin client after plan checks; users have read/delete access only, so limits cannot be bypassed.
- Owner and plan access is read in server code through `getAccess` (`src/lib/access.server.ts`) from `user_roles` and `subscriptions`; never decide the owner from an email or client state.
- Chat uploads are reserved by `prepareUpload`, which records each file in `chat_uploads` (server-only table, private `chat-uploads` bucket) before returning a one-time upload link, so allowances are counted on the server by account, device cookie and hashed network.
- `/api/chat` only passes files it finds in `chat_uploads` for that user and thread, and reopens earlier files via `pickRevisitable` only while the allowance has room; never trust file parts in saved messages on their own.
- Messages containing a video are answered by the video-capable Gemini chat model and re-emitted as `response.output_text.delta` events; all other chat stays on the existing Responses model.
- Video links use exact approved hosts and canonical paths; fixed oEmbed endpoints never follow redirects. Only supported YouTube links become video input; other sites are explicitly metadata-only to avoid invented viewing claims.
- Check raw scripts, headings and editor overlays with shared content rules before parsing or export so truncation does not bypass restrictions.
- The editor imports owner-scoped saved storyboards as drawn clips, rendered with drawScene and exported locally; no AI generation or persistent edit replaces the original video.
- Chat photo edits use the server-side image-edit Gateway surface; save outputs in private storage referenced by messages and verify ownership before signing downloads. Follow-up edits remain tied to the original upload allowance.
