# Lumquo Desktop Bridge — Pairing and Security Contract

## Current implementation status

The repository contains the database foundation, owner-facing pairing API, per-request device authentication, a bounded scene-plan transfer API, and an initial Python desktop companion. The companion stores the cloud credential through Python keyring, provides a localhost-only token-authenticated API, and can sync validated scene-plan JSON with the Blender add-on. The Blender add-on can pull plans into new collections and upload selected Lumquo-created primitives. This is scene-plan integration only; no production migration has been applied.

The schema is deliberately server-only. Browser sessions and authenticated database clients cannot read or mutate pairing challenges, device credentials, or device audit events directly.

## Intended pairing flow

1. An authenticated user opens the Blender integration panel and selects an active project, device label, and requested scene permissions.
2. Lumquo creates a short-lived, one-use challenge bound to that user, project, device label, and requested scopes.
3. The user reviews the challenge and explicitly approves pairing in Lumquo.
4. The server atomically consumes the challenge and creates a project-scoped device identity. The raw high-entropy device credential is returned once and never stored.
5. The user copies the one-time credential into the desktop companion's hidden pairing prompt. The companion stores it in the operating system's secure credential store.
6. Companion requests authenticate over HTTPS; server-side code hashes the presented credential and resolves an active, unexpired device. Blender talks only to the companion's token-protected localhost API.
7. The user can revoke a device from Lumquo. Revocation takes effect on the next cloud request and is recorded in the append-only audit log.

Pairing challenges should expire after a few minutes, be rate-limited, and be invalid after one successful use. Device credentials should be high entropy, returned once, hashed at rest, rotatable, revocable, and given a finite lifetime.

## Permission model

Permissions are project-scoped and limited to these operations:

- `scene:read` — retrieve approved scene-plan data for the paired project.
- `scene:write` — submit a validated scene-plan proposal; it does not authorize arbitrary Blender commands.
- `artifact:read` — download explicitly authorized project artifacts.
- `artifact:write` — upload supported files into the paired project's private artifact storage.

A device never receives account-wide access or access to another project. The server must re-check project ownership, active project status, device expiry/revocation, and the required scope on every request. Archived projects are read-only.

## Non-negotiable safety boundaries

- No arbitrary Python, shell commands, remote code execution, or unrestricted filesystem access.
- Scene changes use the existing bounded declarative scene-plan schema and its primitive allowlist.
- File transfers use bounded sizes, validated names/types, private storage, and project ownership checks.
- No silent overwrites: create new artifact revisions or require explicit user approval for replacement.
- Publishing, destructive edits, paid generation, and account-level changes remain separate explicit approval gates.
- Audit metadata must not contain credentials, pairing codes, file contents, or other secrets.
- Device audit events are append-only; raw credentials are never written to logs.
- The user must be able to revoke access and stop transfers.

## Database foundation in this branch

Migration `20261227120000_create_desktop_bridge_pairing.sql` adds:

- `desktop_pairing_challenges`: project-bound, expiring, one-use challenge hashes and requested scopes.
- `desktop_bridge_devices`: project-bound device identities, hashed credentials, finite expiry, scopes, and revocation state.
- `desktop_bridge_device_events`: append-only audit events for pairing, authentication, transfer, and denied access.

All three tables have RLS enabled and no direct grants to `anon` or `authenticated`. Only trusted server code using `service_role` can access them; the event table grants insert/select but not update/delete. The workspace migration test script checks these grants and the append-only privilege boundary. Server-only credential helpers now generate 256-bit URL-safe secrets, hash them with SHA-256, compare hashes with a constant-time comparison, and validate the narrow scope allowlist. Unit tests cover uniqueness, malformed credentials, digest length, verification, and invalid/duplicate scopes.

Migration `20261227130000_desktop_bridge_approval_and_revocation.sql` adds two authenticated, narrowly scoped database functions. Pairing approval locks and validates the user's unexpired challenge, checks that approved scopes do not exceed the request, verifies the project is still active, consumes the challenge and creates the device plus audit event in one transaction. Revocation is owner-scoped, immediately marks the device revoked, and appends one audit event; repeating a revoke is idempotent. These functions never return or expose the stored credential hash. The migration test now exercises restricted-scope approval and idempotent revocation.

## Authenticated pairing API foundation

Migration `20261227140000_desktop_bridge_challenge_api.sql` adds authenticated functions to create a ten-minute challenge for an active project and list only non-secret device metadata. Challenge creation is project-owner scoped, allows only the four declared permissions, and caps pending challenges at five per project. The route `POST /api/agent/desktop-bridge` exposes `create_challenge`, `approve_pairing`, `list_devices`, and `revoke_device`. Challenge approval returns a generated 256-bit device credential once, with `Cache-Control: no-store`; only its SHA-256 hash is stored. Device listing omits credential hashes. Initial pairing is still owner-mediated: the approved credential must be copied once into the companion's hidden prompt.

## Device-authenticated scene-plan API

Migration `20261227150000_authenticate_desktop_bridge_devices.sql` adds a service-role-only authentication function. It resolves a SHA-256 credential hash, rejects revoked/expired devices and archived projects, updates `last_seen_at`, and returns only safe identity and scope metadata.

`POST /api/agent/desktop-bridge/device` authenticates the device on every request. `list_scene_plans` requires `scene:read`; `upload_scene_plan` requires `scene:write`. Uploads are limited to 256 KB and 100 objects, validate the Blender v1 primitive/material/transform allowlist, reject extra fields and duplicate names, store JSON in the private project artifact bucket, and append an audit event containing metadata only. The endpoint does not execute Python or issue arbitrary filesystem operations. The Python companion exposes a token-protected API bound only to `127.0.0.1:8765`; the Blender add-on uses that local API for Pull Scene Plans and Send Selected. This is a live scene-plan bridge, but not a general project-file transport or a full Blender asset pipeline.

## Device-authenticated Roblox script transfer

The device API also supports versioned Roblox Luau source artifacts using the existing narrow artifact permissions. `list_roblox_scripts` requires `artifact:read`; `upload_roblox_script` requires `artifact:write`. Source is capped at 64 KB, stored in the private project artifact bucket with a SHA-256 checksum, and tagged with its Script class and allowed destination. The companion exposes these operations only through its token-protected loopback API at `/v1/roblox/scripts`.

The Studio plugin at `integrations/roblox/LumquoStudioPlugin.lua` lists reviewed source artifacts and current accepted Luau project files. It preserves the scaffold mapping (`src/shared` → `ReplicatedStorage/Shared`, `src/server` → `ServerScriptService`, `src/client` → `StarterPlayerScripts`); standalone uploaded artifacts go into a `Lumquo Review` folder. Script and LocalScript imports are created disabled; ModuleScripts remain inert unless another script requires them. The plugin can upload exactly one selected Lua source container to the paired project. It does not execute, enable, publish, or run tests automatically. The plugin also supports opt-in capture of new Studio errors and warnings; capture is stopped and uploaded only after a separate user action. This first connector is a controlled source-transfer layer, not a complete Roblox Studio automation agent.

## Remaining implementation gates

- [x] Authenticated owner-facing challenge creation, explicit approval, device listing and revocation; challenge approval is atomic and returns the raw device credential once.
- [x] Device credential authentication with per-request expiry, revocation, active-project and scope enforcement; safe scene-plan list/upload API.
- [x] Desktop pairing panel with project selection, explicit permission review, one-time credential display/copy, device listing and revocation.
- [x] Python desktop companion with OS credential storage, HTTPS cloud sync, inbox/outbox support, and bounded localhost-only Blender and Roblox APIs protected by a separate rotating local token.
- [x] Blender add-on live Pull Scene Plans and Send Selected actions through the local companion API; manual JSON import/export remains available.
- [ ] Credential rotation, reconnect/re-pair guidance and a signed installer/package.
- [x] SHA-256 verification of downloaded scene-plan payloads before validation/import; the API lists only the newest revision per artifact name.
- [ ] Robust retries/cancellation and explicit duplicate-revision handling in the companion.
- [ ] Route-level automated tests for authentication, tenant isolation, scope denials, request limits, signed URL failures and audit-failure rollback.
- [ ] Real Blender runtime test and end-to-end test against a non-production environment.
- [x] First Roblox source-transfer layer: artifact-scoped cloud API, 64 KB Luau validation, checksummed companion transfer, and a Studio plugin that imports scripts disabled for review.
- [ ] Expand beyond primitive Blender scene plans to game-ready meshes, materials, UVs, rigs, animation and supported interchange formats.
- [x] Add opt-in Studio Output error/warning capture with bounded session size, API-key/JWT pattern redaction, explicit stop/upload/clear, artifact:write enforcement and private versioned log artifacts.
- [ ] Run real Roblox Studio playtests and validate Output capture against a non-production place; add bounded repair/retest loops and explicit publish approval.

No migration should be applied to production and no paid execution service is required for this work.
