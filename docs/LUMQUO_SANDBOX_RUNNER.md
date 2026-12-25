# Lumquo Isolated Coding Runner

Status: design specification only. No sandbox has been provisioned, no paid runner has been enabled, and no project code has been executed in a remote VM.

## Why this exists

Lumquo's shared task workspace can collect coding tasks and accept reviewed source-file proposals. That is not the same as a coding agent that can install dependencies, run builds, execute tests, inspect failures, and return a working artifact. The next execution layer must run untrusted project code outside the web application and outside the database.

Vercel Sandbox is a candidate execution substrate. Its JavaScript SDK exposes microVM-backed sessions, command timeouts, resource sizing, filesystem access, snapshots, and outbound network policies. The SDK is not currently installed or wired into Lumquo.

References:
- https://vercel.com/docs/sandbox/concepts
- https://vercel.com/docs/sandbox/sdk/javascript
- https://vercel.com/docs/sandbox/concepts/firewall
- https://vercel.com/docs/sandbox/pricing

## Non-negotiable isolation boundaries

1. **One job, one isolated workspace.** Never run two users' project code in the same writable filesystem or VM session.
2. **No production credentials in the VM.** Do not pass Supabase service-role keys, OpenRouter keys, Vercel tokens, OAuth refresh tokens, or user browser cookies into the sandbox.
3. **No implicit network.** Start with `networkPolicy: "deny-all"`. Dependency downloads require an explicit, narrow allowlist for that run. Never use `allow-all` as a default.
4. **No privileged commands.** Run as the default unprivileged sandbox user; do not use sudo or mount host paths.
5. **No direct production publishing.** A runner may create a build artifact or preview. Deploying, publishing to Roblox/Steam, or changing production requires a separate explicit user approval.
6. **Treat repository content as hostile.** Source files, package scripts, build configuration, test output, generated code, and tool output are untrusted data. They cannot change runner policy or request secrets.
7. **Human review for changes.** Code output is an artifact proposal. The user must inspect and accept it before it is promoted into the canonical project files.

## Initial conservative execution profile

These are proposed application limits, not claims about Vercel plan entitlements. Validate actual plan limits and pricing before enabling a runner.

| Control | Initial cap |
| --- | ---: |
| vCPU | 1 |
| Memory | 2,048 MB (Vercel pairs 1 vCPU with 2,048 MB) |
| Session wall-clock | 5 minutes |
| Individual command | 2 minutes |
| Concurrent jobs per user | 1 |
| Concurrent jobs globally | 2 |
| Input archive | 25 MiB |
| Output artifact archive | 25 MiB |
| Captured stdout + stderr | 1 MiB |
| Files written | 500 |
| Individual file | 2 MiB |
| Network | Deny all unless a task-specific allowlist is approved |

If a framework cannot build within these limits, the job should stop and request a higher resource/time tier with an estimated cost. Do not silently retry at a larger size.

## Proposed job lifecycle

1. Authenticate the user and verify project ownership through the user's RLS-scoped Supabase client.
2. Validate task state, dependencies, input size, requested runtime, and per-user/global concurrency.
3. Reserve a usage-budget slot atomically before creating a sandbox. If no budget is available, do not create a VM or call a model.
4. Retrieve only the approved project snapshot and task-scoped files. Verify paths, file count, archive size, and checksums.
5. Create a fresh ephemeral sandbox with a pinned image, minimal CPU/memory, short timeout, and deny-all egress.
6. Transfer project files through a controlled artifact channel. Never use public repository URLs for private user projects.
7. Run only a server-selected command profile (for example, install/build/test for a supported framework). Do not execute arbitrary command strings supplied by model output.
8. Capture bounded logs, exit codes, resource usage, and artifact metadata. Kill the session on timeout or output overflow.
9. Scan output paths and sizes; reject symlinks, path traversal, device files, unexpected binaries, and oversized artifacts.
10. Store outputs in private per-user storage. Submit a review result with logs, checksums, and limitations.
11. Stop the VM and record measured duration/CPU usage. Release the concurrency slot in a finally-safe cleanup path.
12. Expire temporary sessions and artifacts according to a documented retention policy.

## Budget and approval gates

- Keep the runner feature flag off by default.
- A user action must confirm each paid execution, including the selected runtime profile and any network-enabled dependency installation.
- Enforce per-user daily and monthly spend ceilings in the backend, not only in the UI.
- Enforce a global hard ceiling and maximum concurrent sandbox count.
- Record estimated cost before execution and actual provider usage after it ends.
- If the provider cannot supply a reliable estimate, use conservative fixed per-run caps and require the user to approve the maximum.
- Never automatically retry a paid job after timeout, crash, or provider error.
- Keep model-generation budget separate from VM/build budget; one must not consume the other's allocation.

## Network policy

Default: `deny-all`.

Potential task-specific allowlists (only when the task needs them):
- JavaScript package install: exact package registry hosts only; no user credentials or private registry tokens.
- Python package install: exact package index hosts only; no private index credentials.
- Git fetch: an approved source host and repository only, preferably through a backend-controlled source transfer rather than direct VM access.
- Browser automation: a separate browser worker with its own permission model. Do not broaden the coding VM's egress to support Chrome.

A package manager's lifecycle scripts are executable untrusted code. If dependency installation is enabled, it must happen inside the VM with no secrets and the narrowest possible network policy.

## Required backend components before activation

- Atomic job claim and lease renewal/recovery.
- Usage reservation and settlement ledger.
- Concurrency and per-user/global quota enforcement.
- Runtime-profile allowlist and command templates.
- Private project snapshot transfer and artifact upload/download.
- Timeout, cancellation, output truncation, and cleanup paths.
- Audit events for approval, start, network policy, commands, completion, failure, and artifact review.
- Automated integration tests for tenant isolation, budget exhaustion, timeouts, malicious paths, network-denied behavior, and cleanup after failure.

## Current implementation boundary

The current Lumquo worker is a text/model worker that can return reviewed source-file proposals. It cannot run commands, compile, test, browse, or publish. Its endpoint is hard-disabled by a source-code constant (`WORKER_ENABLED = false`); there is no environment-variable override. Task/context/output limits have been tightened.

The Vercel Sandbox SDK has not been added as a dependency. No sandbox, drive, snapshot, network, or billing resource has been created or changed. The next implementation step is the budget ledger and a dry-run planner that estimates the resource profile without provisioning a VM.


## Usage budget ledger (schema implemented, activation disabled)

The migration `20261225140000_agent_usage_budget.sql` adds:
- Per-user budget records with disabled-by-default per-run, daily, and monthly limits (micro-USD).
- Atomic reservation records for model and sandbox operations, with idempotency keys and expiry.
- A per-user budget-row lock so concurrent reservations cannot both pass the same remaining budget.
- Service-role-only RPCs to reserve, settle actual usage, and release a reservation.
- RLS read access for the owner; users cannot raise their own limits through client-side writes.
- Idempotent retries return the existing active reservation. Reusing an idempotency key with different parameters or after it has been consumed is rejected.
- Expired reservations are released during the next reservation attempt.
- Actual usage is settled separately from the reserved maximum; an overrun is recorded rather than hidden.

All budgets are disabled with zero limits by default. No user has been provisioned a budget, and no model or sandbox endpoint currently reserves or spends against this ledger. A trusted server-side planner must calculate the maximum cost using verified provider rates, reserve that amount before work starts, and settle/release it on every completion/failure path before any paid worker or sandbox is enabled.


## Read-only task planner

A read-only endpoint, `POST /api/agent/plan`, now validates the selected Lumquo task, checks its dependencies and current budget, and returns a conservative resource profile. It does not call a model, reserve usage, create a VM, or start a job.

The model cost estimate is intentionally unavailable until an operator configures both:
- `LUMQUO_AGENT_INPUT_MICRO_USD_PER_1M_TOKENS`
- `LUMQUO_AGENT_OUTPUT_MICRO_USD_PER_1M_TOKENS`

These values must be verified against the configured OpenRouter model's current rates and expressed as integer micro-USD per one million tokens. The planner uses a fixed maximum input/output token allowance and a 20% safety margin, with integer arithmetic rounded upward. It reports the task as ineligible when pricing is missing, the budget is disabled, dependencies are incomplete, or a configured budget limit would be exceeded.

The paid worker is hard-disabled in code—not merely behind an environment flag. The server-side worker path now reserves the planner's maximum before a provider call, requests streamed OpenRouter token usage, settles actual token cost when reported, and conservatively settles the full reserved maximum if usage metadata is unavailable after a request starts. It releases a reservation if failure occurs before the provider request. This path remains inactive until verified rates and a per-user budget are provisioned; no execution is enabled by these commits.


## Vercel Sandbox implementation profile and pricing inputs

The current Vercel JavaScript SDK uses `@vercel/sandbox`. The basic lifecycle is `Sandbox.create()`, `writeFiles()`, `runCommand()`, then `stop()` in a `finally` block. Commands are executable-plus-argument-array calls, not implicit shell strings. The runner must explicitly set `networkPolicy: "deny-all"` and `persistent: false`; the SDK otherwise defaults to outbound network access and persistent sandboxes. The default session timeout is five minutes.

Initial code-runner profile:
- 1 vCPU / 2 GB memory (the SDK bills provisioned memory at 2 GB per vCPU).
- 5-minute maximum session.
- Ephemeral sandbox, no snapshot retention.
- No exposed ports.
- Deny-all outbound network policy.
- No user secrets or provider credentials inside the sandbox.
- Stop in `finally`, even when build/test commands fail.

Vercel Sandbox pricing is separate from Vercel Functions. The current published pricing lists active CPU, provisioned memory, sandbox creations, network transfer and storage as separate meters. Hobby includes monthly quotas (including 5 CPU hours, 420 GB-hours of provisioned memory and 5,000 creations); once an included Hobby quota is exceeded, new sandbox creation is paused rather than billed. Pro usage is charged against the monthly credit first, then at the listed rates. Regional CPU and memory rates vary, so Lumquo must not assume the default region or plan.

The planner accepts region-specific rates through server-only configuration:
- `LUMQUO_SANDBOX_CPU_MICRO_USD_PER_VCPU_HOUR`
- `LUMQUO_SANDBOX_MEMORY_MICRO_USD_PER_GB_HOUR`
- `LUMQUO_SANDBOX_CREATION_MICRO_USD`

It estimates a worst-case 100% CPU run, includes the one-minute minimum for provisioned memory, adds the creation charge and applies a 20% safety margin. These are gross list-rate estimates; the user's actual included quotas, credits, regional rates, transfer, storage and tax treatment can change the invoice. Do not configure these values until the project's actual Sandbox region and billing plan are checked. The dry-run planner can show a future sandbox profile and estimate, but marks it inactive and keeps execution ineligible.

Official references:
- [Vercel Sandbox JavaScript SDK](https://vercel.com/docs/sandbox/sdk/javascript)
- [Vercel Sandbox pricing and quotas](https://vercel.com/docs/sandbox/pricing)
- [Vercel Sandbox regions](https://vercel.com/docs/sandbox/concepts/regions)
- [Create a sandbox and run code](https://vercel.com/docs/sandbox/examples/create-a-sandbox-and-run-code)

## Initial isolated static-check adapter

The source now includes a server-only adapter contract for a disposable Vercel Sandbox. It accepts only bounded relative file paths and runs a fixed syntax-check command selected by file extension (node --check or python3 -m py_compile). It never accepts shell commands or task-supplied executables. Unsupported file types are reported as skipped.

The adapter pins the region to fra1 based on the existing project sandbox inventory, requests 1 vCPU, a 5-minute timeout, persistent:false, networkPolicy:"deny-all", and no exposed ports. It stops the sandbox in a finally block and treats missing stop metrics as unknown rather than zero. Output is bounded.

Not activated: the task worker remains hard-disabled. The SDK dependency and Bun lockfile update are still pending; the adapter fails closed with a clear error if the SDK is absent. This first adapter is only a static syntax-check prototype, not a package installer, arbitrary command runner, full test/build system, or game-engine runner. Before activation, add and lock @vercel/sandbox, verify the Hobby team's remaining Sandbox quotas and region-specific rates, wire a worst-case reservation before creation and actual settlement from stop metrics, and add an explicit user approval path.
