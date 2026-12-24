# Lumquo AI

Lumquo is an all-in-one AI workspace. The current application includes conversational AI, saved chats, image editing, subscriptions, file uploads, and a browser-based storyboard/video editor. The longer-term product roadmap includes a unified image/video studio, coding agent, and permission-scoped integrations.

This repository is being prepared for an independent deployment. The existing Lovable deployment is intentionally kept separate until the replacement has been tested and approved.

## Development

Requirements: Node.js 22+ and Bun (the repository includes `bun.lock`).

```sh
git clone https://github.com/genecrausu-crypto/lumquo-ai.git
cd lumquo-ai
git checkout migration/independent-platform
bun install
cp .env.example .env
# Fill in the local Supabase settings in .env.
bun run dev
```

Useful scripts:

- `bun run dev` — local development server
- `bun run build` — production build
- `bun run preview` — preview a production build
- `bun run lint` — ESLint
- `bun run test` — Vitest

## Environment configuration

See [`.env.example`](.env.example). Never commit a real `.env` file, service-role key, provider API key, database password, OAuth client secret, or Stripe secret. Keep privileged keys in server-side environment settings only.

The browser needs the Supabase project URL and publishable key. Server-side code additionally needs the service-role key and the upload fingerprint secret. Stripe settings are only needed when billing is enabled.

## Migration status

See [the independent migration plan](docs/INDEPENDENT_MIGRATION.md) for the architecture, safety rules, verification gates, and cutover sequence.

No production data or live deployment should be changed until the independent environment has passed the acceptance checks and the project owner approves cutover.
