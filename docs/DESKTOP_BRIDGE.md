# Lumquo Desktop Bridge — Pairing and Security Contract

## Current implementation status

The repository contains the database foundation, owner-facing pairing API, per-request device authentication, a bounded scene-plan transfer API, and an initial Python desktop companion. The companion synchronizes validated scene-plan JSON through inbox/outbox folders and stores its device credential through Python keyring in the operating-system credential store. It is not yet a live Blender network client, and no production migration has been applied. The Blender add-on remains a local JSON import/export tool.

The schema is deliberately server-only. Browser sessions and authenticated database clients cannot read or mutate pairing challenges, device credentials, or device audit events directly.

## Intended pairing flow

1. An authenticated user opens an active project and chooses **Connect desktop app**.
2. The server creates a short-lived, one-use challenge bound to that user, project, device label, and an explicit allowlist of requested scopes.
3. The desktop companion displays a short pairing code. The companion proves possession of a high-entropy secret over HTTPS; the server stores only its SHA-256 hash.
4. The user reviews the device label, project, and exact permissions in Lumquo and explicitly approves pairing.
5. The server atomically consumes the challenge and creates a project-scoped device identity. The raw device credential is returned once and never stored.
6. The companion stores the credential in the operating system's secure credential store. Requests authenticate over HTTPS; server-side code hashes the presented credential and resolves an active, unexpired device.
7. The user can revoke a device from Lumquo. Revocation takes effect on the next request and is recorded in the append-only audit log.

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

Migration `20261227140000_desktop_bridge_challenge_api.sql` adds authenticated functions to create a ten-minute challenge for an active project and list only non-secret device metadata. Challenge creation is project-owner scoped, allows only the four declared permissions, and caps pending challenges at five per project. The route `POST /api/agent/desktop-bridge` now exposes `create_challenge`, `approve_pairing`, `list_devices`, and `revoke_device` actions. Challenge approval returns a generated 256-bit device credential once, with `Cache-Control: no-store`; it stores only the SHA-256 hash. Device listing omits credential hashes. This is an authenticated owner-facing API foundation, not yet a desktop companion protocol: the challenge is created by a signed-in Lumquo user and must be securely passed to the intended companion out-of-band. No companion client or device-authenticated resource API exists yet.

## Device-authenticated scene-plan API

Migration `20261227150000_authenticate_desktop_bridge_devices.sql` adds a service-role-only authentication function. It resolves a SHA-256 credential hash, rejects revoked/expired devices and archived projects, updates `last_seen_at`, and returns only safe identity and scope metadata.

`POST /api/agent/desktop-bridge/device` authenticates the device on every request. `list_scene_plans` requires `scene:read`; `upload_scene_plan` requires `scene:write`. Uploads are limited to 256 KB and 100 objects, validate the Blender v1 primitive/material/transform allowlist, reject extra fields and duplicate names, store JSON in the private project artifact bucket, and append an audit event containing metadata only. The endpoint does not execute Python or issue arbitrary filesystem operations. This is scene-plan JSON transfer only, not a general project-file transport or a live Blender connection.

## Remaining implementation gates

- [x] Authenticated owner-facing challenge creation, explicit approval, device listing and revocation API actions; challenge approval is atomic and returns the raw device credential once.
- [x] Device credential authentication with per-request expiry, revocation, active-project and scope enforcement; safe scene-plan list/upload API.
- [ ] Credential rotation and a companion pairing UX that securely stores the credential in the operating system.
- [ ] Minimal desktop companion with OS secure credential storage and explicit connect/disconnect controls.
- [ ] Blender add-on HTTPS transport using the authenticated device API; current import/export remains a manual JSON handoff.
- [ ] Upload/download integrity checks, audit events, retries, cancellation, and no-overwrite semantics.
- [ ] Automated API, tenant-isolation, expiry, replay, revocation, permission, and transfer tests.
- [ ] Real Blender runtime test and end-to-end test against a non-production environment.

No migration should be applied to production and no paid execution service is required for this work.
