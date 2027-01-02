# Latest development update — December 31, 2026

- Clarified the composer model picker as **Chat** and explained that Create image uses its own image provider, preventing the chat-model names from implying control over image generation.
- Connected Lumquo's Chat "Create image" action to Pollinations Classic's anonymous no-key image endpoint. The workflow now uses a bounded 768×768 JPEG request, safe filtering, private-feed mode, a 20 MiB response ceiling and JPEG signature validation. The provider's public limit is one free image every 45 seconds per IP; each successful generation still consumes Lumquo's existing photo allowance.
- Removed the automatic OpenRouter/Cloudflare image-provider fallback from this user-facing route. It does not read or call paid provider credentials, and provider errors fail closed without switching providers.
- Added mocked tests for the no-key request boundary, rate-limit response, content-type/signature validation and oversized responses. These tests make no network or paid-provider calls.
- This is image generation only; it does not restore paid chat models or paid photo editing.


- Extracted Pollinations Classic URL construction into a pure, unit-tested provider boundary. The helper pins the destination to the documented HTTPS origin, percent-encodes the prompt as a path segment, fixes output dimensions at 768×768, and rejects empty/oversized prompts or invalid seeds.
- Updated the provider picker to use the tested builder. This remains a user-initiated browser request to the explicitly free-limited public image endpoint; it does not add credentialed adapters, invoke paid/metered providers, or create an automated AI-video route.
- Before this change, exact branch head `3de0ba5c88031da5836094b0b7ba396d3abc5aee` had passing GitHub Quality push #1187 and PR #1188, including Windows desktop tests, PostgreSQL migration validation, Blender contracts, Supabase MCP type-check, formatting, lint, Vitest, production build and strict TypeScript. The exact-head Vercel preview was READY: https://lumquo-7uj0mxy3h-genecrausu-3414.vercel.app/.
- Google Vids' current temporary consumer-app offer remains up to 25 AI video generations per month through January 31, 2027, per Google's December 16, 2026 announcement. This is manual export/import only, not a Lumquo API or a free developer API. No video allowance was used.
- No true AI-video provider adapter is connected. The storyboard renderer is not AI-generated footage. No paid provider, credentials, production deployment, migration, sandbox or local GPU generation was used.

# Latest development update — December 30, 2026

- Updated the Google Vids consumer-app entry using Google's December 16, 2026 announcement: up to 25 AI videos per month at no cost through January 31, 2027 for personal Google and Workspace accounts, with account eligibility/rollout caveats. This remains a manual consumer-app workflow; Lumquo does not connect to Vids or consume the user's allowance, and no free developer API is implied.
- Corrected the Video Provider Registry's LTX local route from `planned` to `blocked` because the known 4 GB Radeon RX 580 is incompatible. Added regression assertions for both truthful states.
- Reconfirmed that no true AI-video provider adapter is registered. Video Studio's storyboard animation is not AI-generated footage; no test video was created and no user allowance was consumed.
- Verification on previous exact head `cd0ce722eb40aaac2c0c733c97c6bd8e68099712`: GitHub Quality push run #1185 and PR run #1186 passed, including Windows desktop companion tests, PostgreSQL 17 migration validation, Blender contracts, Supabase MCP type-check, Prettier, lint, Vitest, production build and strict TypeScript. Exact-head Vercel preview was READY: `https://lumquo-e6g3vuyk6-genecrausu-3414.vercel.app/`.

# Latest development update — December 29, 2026

- Added read-only local inspection of installed 7 Days to Die `ModInfo.xml` files. Lumquo now displays mod names, authors, versions, descriptions, declared dependencies and metadata warnings in the Integrations panel. XML is size-bounded, DTD/entity declarations are rejected, and malformed or unsafe metadata is reported as unknown rather than trusted.
- Added regression coverage for dependency extraction, malformed XML, entity declarations, symlinked metadata, size limits and read-only behavior.

- Added a curated 7 Days to Die mod-source directory in the Game Mod Manager: the developer-hosted community forum, Nexus Mods, and 7DaysToDieMods.com. Links open in a new tab; downloads remain manual and user-selected. Lumquo does not scrape, auto-download, redistribute archives or imply that a listed mod is compatible.
- Added tests for unique HTTPS links, manual-only access and mandatory author/version/license review.

- Added Cloudflare Workers AI FLUX.1 schnell as a cloud image-provider candidate. Its 10,000-neuron daily free allocation is documented separately from paid-plan overage ($0.011/1,000 neurons); account/API setup is required, so it is classified as metered, disconnected, and disabled by default. No credentials or provider calls were added.
- Corrected the Game Mod Manager capability registry to reflect the existing Integrations UI and localhost desktop companion: Steam discovery, read-only inventory, ZIP preview, explicitly approved installation and manifest-scoped uninstall are implemented. The capability remains limited pending real Windows/browser/game verification.
- Updated capability and provider-registry regression tests to enforce those truthful states.

# Latest development update — December 28, 2026

- Clarified the Chrome loopback-network permission prompt in the Game Mod Manager panel and included a specific connection-error hint.
- The first localhost request remains user-initiated by the Connect button; no local network access is attempted automatically on page load.

# Latest development update — December 28, 2026

- Fixed the desktop companion's documented \`serve\` command so it starts the localhost server instead of falling through into the folder-sync code path.
- Added local-only serve mode: a stored cloud device credential is optional. Game Mod Manager routes work without cloud pairing; Blender/Roblox cloud-backed routes return 403 before any cloud request when unpaired.
- Added regression coverage for starting the server with and without a stored device credential, local Game Mod Manager access without pairing, and fail-closed cloud routes.
- Updated the Integrations panel to show the exact current Lumquo origin in its launch command, with a copy action, and explicit one-time \`keyring\` setup instructions.
- Local ZIP mod management remains on the user's PC; no cloud credentials or paid services are required for that workflow.

# Latest development update — December 28, 2026

- Added the Game Mod Manager panel to the authenticated Lumquo Integrations page.
- The panel accepts the local companion token in memory only, connects to the fixed 127.0.0.1 endpoint, discovers Steam-installed 7 Days to Die copies, and loads the selected Mods-folder inventory and active Lumquo install manifests.
- Users can select a local ZIP archive, inspect the destination file list and conflicts, then confirm local installation; managed installs can be safely uninstalled after a second confirmation.
- The UI never accepts an arbitrary local URL or game-folder path, does not persist the local token in browser storage, and uploads mod ZIP bytes only to the user's own localhost bridge, not Lumquo cloud.
- Manual ZIP installs into the game-root Mods folder are supported; Steam Workshop subscription management and real Windows/Steam/game verification remain outstanding.

# Latest development update — December 28, 2026

- Added an opaque, stable, path-derived ID to every Steam-discovered 7 Days to Die installation so browser clients never send a local filesystem path.
- Added loopback Game Mod Manager routes for Steam game discovery, read-only inventory, active Lumquo-managed installs, ZIP dry-run preview, approved ZIP installation and manifest-scoped uninstall.
- Added exact-origin CORS for the configured HTTPS Lumquo app, restricted preflight methods/headers, Host validation and the existing per-session random local token requirement.
- ZIP uploads use bounded \`Content-Length\`, \`application/zip\` only, stream to a temporary file on the user's PC, and are deleted after the local preview/install operation. No archive bytes are sent to the cloud server.
- Install and uninstall require exact local approval headers; all destinations are derived from fresh Steam discovery and are never supplied by the browser.
- Added bridge tests for exact/foreign origins, game discovery, inventory scoping, arbitrary path/query rejection, ZIP preview/install, approval and manifest-scoped uninstall.

# Latest development update — December 28, 2026

- Added bounded Steam discovery for 7 Days to Die using Steam App ID \`251570\`, the installed game's app manifest and up to 20 library locations from \`libraryfolders.vdf\`.
- Game discovery validates regular directories and rejects symlink/reparse paths; no arbitrary disk scan or cloud-supplied game path is accepted.
- Added local inventory and active Lumquo install summaries for use by the desktop bridge. Uninstalled manifests are excluded from active install listings.
- Added tests for primary and secondary Steam libraries, invalid/missing app manifests and active install summaries.

# Latest development update — December 28, 2026

- Added safe, manifest-scoped uninstall for 7 Days to Die installs performed by Lumquo. The command requires the generated install ID and exact confirmation phrase \`UNINSTALL 7 DAYS TO DIE\`.
- Preflight checks every manifest destination under \`Mods\`, verifies installed-file hashes, checks backup paths and original-file hashes, and stops without changes when any file has been modified or a backup is missing/tampered.
- Created files are removed and overwritten files restored from verified backups. The install manifest is retained and marked uninstalled. A failed restore rolls back prior uninstall steps using verified snapshots; incomplete rollback records recovery state.
- Added tests for normal uninstall, restoring prior versions, refusing modified installed files and corrupted backups, explicit approval, simulated mid-uninstall failure/rollback and CLI cancellation.

# Latest development update — December 28, 2026

- Added an opt-in local ZIP installation transaction for 7 Days to Die. The CLI shows the validated plan and requires the exact phrase \`INSTALL 7 DAYS TO DIE\` before writing any game files.
- Files are streamed into a temporary staging folder on the game volume, size-checked and checksummed before replacement. Existing files are backed up under Lumquo's local application state outside the game folder, with a manifest that records installed and original hashes.
- The transaction rechecks the archive and destination plan before commit, rejects unsafe destination components and rolls back already-applied files on failure. Incomplete rollback leaves a recovery record and keeps backups.
- Added regression coverage for explicit approval, successful install, external backups, overwrite opt-in, rollback after a simulated mid-transaction failure and the CLI cancellation path.
- This remains a local command, not yet exposed through Lumquo's cloud UI or paired desktop bridge. Safe uninstall and real-device/game verification remain outstanding.

# Latest development update — December 28, 2026

- Added a ZIP dry-run planner for the 7 Days to Die desktop mod workflow. It validates archive paths and entry types, detects \`ModInfo.xml\` roots, removes common wrapper folders, and shows exact destinations beneath the game-root \`Mods\` folder.
- The preview reports unrelated entries excluded from installation, current-file collisions, replacement/backup requirements and bounded file/expanded-size totals. It does not extract or write files.
- Added regression coverage for single-mod and multi-mod ZIPs, wrapper folders, traversal, reserved names, symlinks, overwrite previews, structural conflicts and the no-write CLI path.

# Chat provider cost and fallback safety — December 28, 2026

- [x] Make Muso use the verified free Muse Glimmer 1.5 API variant (meta/muse-glimmer-1.5:free) and keep the OpenRouter Free Models router as a free-only option.
- [x] Set Muso as the default selectable chat model; restore only currently enabled models from browser preferences.
- [x] Disable GPT-6 Astra and GPT-6.3 Astra paid API routes until explicit provider/cost approval; enforce the restriction on the server as well as in the selector.
- [x] Remove the automatic paid-model-to-Muso retry. A selected model now either answers or returns its own error; no unannounced model substitution occurs.
- [x] Pause photo editing while its separate image-edit API requires credits and has not been approved; block requests server-side and explain the reason in the composer.
- [x] Give distinct user-facing errors for chat-provider credit/usage failures and the separately configured paid photo-edit provider.
- [ ] Verify a real authenticated free-model chat request on the preview deployment. Automated tests cannot verify the OpenRouter account's live free-model quota or runtime access.
- No credits were purchased, no API key or environment variable was read or changed, and no paid provider request was made during this change.
# Photo-editing automated verification — December 28, 2026

- Added provider-adapter tests for reference-image request shape, explicit PNG output, missing provider configuration, unsupported source types and provider payment errors.
- Validate the PNG signature before saving the output under a .png path; reject oversized encoded responses before decoding to keep allocation bounded.
- These tests use mocked provider responses only. They make no paid API calls and do not read or modify user photos.
- Authenticated chat/reload/download browser testing and exact date-edit accuracy on a real user photo remain open; they require an authenticated browser session and a real test image.

# Latest development update — December 28, 2026

- Hardened the read-only Game Mod Manager scanner with independent limits for total filesystem entries (10,000) and directory depth (32), preventing inventories with huge numbers of empty folders or pathological nesting from consuming unbounded traversal work.
- Added regression coverage for entry-count and nesting limits. Corrected the scanner test name so it no longer claims to execute the CLI when it calls the scanner function directly.
- This remains a local, user-invoked inventory helper. No desktop/cloud inventory endpoint or file-writing operation was enabled.

# Latest development update — December 28, 2026

- Added `integrations/desktop/mod_manager.py`: a standalone, explicitly user-invoked read-only inventory scanner for a selected game folder and relative mod directory.
- The scanner returns bounded relative file paths and sizes only. It rejects traversal, absolute paths, symlinks/reparse points, special files, excessive file counts and oversized files/inventories. It does not read file contents, upload inventory data, install, update, delete or launch games.
- Added Python regression tests for path safety, selected-folder boundaries, symlink rejection, file-count/size limits and read-only behavior.
- Documented the command and its limits in the desktop companion README and Game Mod Manager design.
- This remains a local helper, not a cloud-connected mod installer. Desktop pairing, authenticated inventory transfer, staged writes, backups, rollback and safe uninstall are not implemented by this addition.

# Latest development verification

- Latest implementation code head: `0bfde5dc091dd707ed3b379332d9f56c5ecc0cb3`.
- GitHub Actions Quality workflow run `52308931657` (run #1003, push) and `52308941329` (run #1004, pull request) both **passed** on that exact head.
- Verified gates: PostgreSQL 17 migration validation, desktop/Blender contract tests, Supabase MCP Deno type-check, Prettier, lint workflow step, Vitest, production build and strict application TypeScript.
- Exact-SHA Vercel preview is **READY**: [Open Lumquo preview](https://lumquo-pyedn6n25-genecrausu-3414.vercel.app/). Deployment `dpl_DhFjzPFMd32jbmy78kz1zcqqKEXy`, target `null` (preview only, not production).
- Added bounded execution-session retries. Claim attempts are counted from append-only claim-event history per task/session; explicit failure reports and expired leases are retried only within a three-claim limit, then the task is blocked for owner intervention. The next-step MCP invocation reconciles expired leases before claiming another task.
- Added read-only whole-plan session progress to `lumquo_get_execution_session`: planned-task completion/progress, current-wave size, task status counts, per-task claim attempts and attempts remaining, active/expired leases, owner-review items, dependency-blocked task IDs and a suggested next action.
- Added the same retry-aware progress to the Studio workspace through an authenticated, read-only status endpoint. The UI displays resolved progress, ChatGPT-ready work, active tasks, owner review, blocked tasks, next action and each current-wave task's retry budget. Status refresh is tied to session status, current wave, session events and task changes; old snapshots are cleared while refresh is pending.
- Added PostgreSQL regression coverage for owner review: rework returns a reviewed task to queued without consuming a claim attempt or advancing the current wave; resubmission still enters review; explicit owner acceptance completes the prerequisite and advances to the dependent task. The append-only session history records the wave change.
- The status helper validates arbitrary JSON claim-event payloads before reading session identifiers and recommends owner intervention whenever any planned task is missing, even if another task is ready to claim.
- Tests cover whole-plan progress, session-scoped claims, malformed JSON payloads, expired third attempts, ordinary dependency blocks versus retry exhaustion, incomplete plans, owner-review waits and paused/empty sessions. PostgreSQL tests verify retry limits, lease recovery, exhausted-claim rejection, cancellation lease cleanup, owner rework/acceptance progression and authenticated-only failure reporting.
- This remains a guarded, one-task-per-invocation orchestration flow—not an autonomous background worker. Paid model/provider execution, browser actions, publishing, Blender runtime and Roblox Studio runtime are not enabled or verified.
- Authenticated browser end-to-end testing and real Roblox Studio/Blender runtime verification remain outstanding. Paid task worker, sandbox, production aliases, credentials, billing changes and production migrations remain untouched.

# Current owner access request

- [x] Confirm genecrausu@gmail.com has the server-controlled owner role.
- [x] Remove the owner's daily chat quota; preserve other users' quotas and safety protections.
- [x] Owner quota tests passed; package compatibility check passed.
- [ ] Verify exact photo-date editing accuracy on the user's real photo after the authenticated browser workflow is available.

# Chat photo editing

- [x] Add an Edit photo choice beside normal chat, using one attached or eligible saved photo.
- [x] Save edited results privately with the conversation and expose the saved result after reload with a signed download path.
- [x] Enforce the one-photo requirement and prevent reuse of a saved photo from bypassing the original photo allowance; retain existing chat safety checks.
- [x] Add unit/rule tests for photo selection, allowance reuse and user/thread-owned storage paths.
- [ ] Run authenticated browser checks for a new upload and an eligible saved photo, including reload and download.
- [ ] Verify exact date-edit accuracy on a real user photo.

# Lumquo video studio

- [x] Video studio page: idea, animation style, length, library of finished videos.
- [x] Multi-scene stories: storyboard written from the idea, scenes created one after another, played as one video.
- [x] Limits: Standard 5 videos/day up to 1 minute; Premium 10 videos/day up to 8 minutes; owner unlimited daily videos.
- [x] Restrictions: stylized animation only, no realistic footage, no real people or harmful content.

# Owner exception and chat uploads

- [x] Owner account (genecrausu@gmail.com) confirmed and marked as owner.
- [x] Owner gets unlimited video creation; everyone else keeps their limits.
- [x] Photo and video attachments in chat; free plan 8 photos and 8 videos every 3 days, Premium and owner unlimited.
- [x] Limits tied to device and network; no follow-up work on files once uploads are used up.
- [x] Owner unlimited video view checked in their signed-in account.
- [ ] Network part of the upload limit needs checking on the published site (cannot be exercised in the test environment).

# Free editor and code-drawn videos

- [x] Free video editor in the browser is linked from the chat sidebar and includes local media import, clip ordering/trimming, text overlays, music controls and local export.
- [ ] Test the editor with real clips in an authenticated browser session, including trim, reorder, music and exported playback.
- [x] AI video removed: every video is drawn in the browser from the person's script, so no video uses credits.
- [x] People write the script themselves, one scene per line; the chat writes a ready-to-paste script on request.
- [x] Drawn-video flow checked in a browser (scene limit, saving, playing, daily allowance, deleting).

# Daily video limits and timing

- [x] Allowance tests: 5 daily free videos, unchanged Premium count and owner exception; timing tests: 4 scenes = 1 minute, 32 scenes = 8 minutes.
- [x] Browser: owner unlimited view, script duration on desktop/mobile, four-scene save, 15-second scene advance, and test video deletion.

# Clearer essentials and Premium allowance

- [x] Simplified main chat page and script guidance checked on desktop and mobile.
- [x] Tests passed for Premium 10 daily videos, Standard 5, and owner unlimited.

# Safe video links and Lumquo editor panel

- [x] Trusted-site links: public YouTube metadata input; Vimeo/TikTok metadata only; unknown/redirect sites and unsafe metadata are rejected by the current validation path.
- [x] Video script and editor text restrictions have unit/rule coverage.
- [x] Saved Lumquo videos panel lists saved storyboard scenes and hands them to the editor as editable clips.
- [x] Unit tests cover provider URL validation and video text rules.
- [ ] Authenticated browser test: YouTube metadata, Vimeo/TikTok metadata-only behavior, blocked redirect/unknown links, saved-video import, editing and export.

# Unified project engine — current implementation

### Implemented foundations

- [x] Add reusable blueprints for YouTube Shorts, games, websites/apps and general projects.
- [x] Create ordered task graphs with dependency links without invoking a model or consuming generation credits.
- [x] Create each starter blueprint's tasks and dependency graph in one database transaction, with audit events and rollback on invalid dependencies.
- [x] Separate specialist roles (writer, researcher, designer, coder, QA, etc.) from the actual task executor.
- [x] Route game and app code proposals to ChatGPT MCP rather than the paused paid Lumquo worker.
- [x] Define a safe code-proposal contract and retain owner approval before creating versioned project files.
- [x] Return rejected work to its original assignee rather than hard-coding Lumquo as the rework destination.
- [x] Persist project briefs, target platform, visual style guide, success criteria, constraints and Short narration/style.
- [x] Inject selected project context into authenticated project chat and chat image-generation requests.
- [x] Add a truthful capability registry for available, limited and unconnected features.
- [x] Show task progress, prerequisites, project files and versioned artifact references in the workspace.
- [x] Group artifact library entries by asset name with expandable, newest-first revision history.
- [x] Enforce unique per-project artifact name/version revisions and retry concurrent version collisions.
- [x] Show recent task activity, actor and timestamp from the project audit trail.
- [x] Generate individual versioned scene images in the project using the existing image endpoint and normal photo allowance.
- [x] Hand private scene images to the local browser editor as editable photo clips, mapping latest image revision to its scene narration and timing.
- [x] Create a drawn storyboard draft in Video Studio and link it to the project.
- [x] Export Short narration, scene-timed SRT captions and a JSON project manifest.
- [x] Add append-only project-level history for creation, memory edits, updates and archive/restore actions, with owner-only read access.
- [x] Browse accepted source-file revisions and restore an older revision as a new immutable current version.
- [x] Enforce safe project code-file paths, block secret/config and dependency folders, and reject case-insensitive duplicate paths at database level.
- [x] Validate project history, revision restore, tenant isolation and code-path rejection in the PostgreSQL 17 migration test.
- [x] Rename projects and archive/restore them from the workspace with append-only lifecycle history.
- [x] Make archived projects read-only in the workspace API for task creation, task review, dependencies, artifacts and file restore.
- [x] Enforce archived-project read-only rules in PostgreSQL triggers for tasks, dependencies, artifacts, source files and task events.
- [x] Block direct project metadata edits and both ChatGPT/Lumquo task claims while a project is archived.
- [x] Reject image-generation and Video Studio project handoffs for archived projects.
- [x] Test direct database bypass attempts, blocked claims/review/restore, archive history and successful restore-to-active in PostgreSQL 17.
- [x] Add a strict application-wide TypeScript check after the TanStack route tree is generated in CI.

### Remaining product work

- [x] Add private, owner-scoped uploads for source files, documents and ZIP builds (10 MB per file), with versioned registration and signed previews/downloads.
- [x] Export current accepted project-file revisions as a portable ZIP with a manifest and import/readme notes, with cross-platform safe-path and collision checks.
- [x] Export a YouTube Short Factory package as one ZIP containing the narration script, timed captions, project manifest and only the scene images already generated and saved; missing visuals are explicitly listed.
- [x] Keep Short package export available when an individual saved image link has expired or fails to download; the missing scene is listed instead of aborting the script/captions export.
- [ ] Extend the private artifact bucket to media uploads only when they can reuse the existing photo/video allowances; audio generation remains provider-dependent.
- [x] Add dedicated structured project requirements with acceptance criteria, categories, priorities and status, plus immutable decision records with rationale, alternatives and superseding links; enforce owner RLS and active-project guards.
- [x] Derive task readiness from dependency state in the workspace: distinguish ready, waiting, blocked, active, review and terminal tasks without invoking any worker.
- [x] Build a deterministic, read-only execution plan that groups independent queued tasks into dependency-ordered waves and identifies blocked, invalid and cyclic dependencies.
- [x] Surface the next eligible task wave and dependency-cycle warnings in the workspace; planning never claims or executes work.
- [x] Add a deterministic execution checkpoint policy for autonomous, user-testing and owner-approval modes; paid, destructive, external, publishing and sensitive actions always require separate approval.
- [x] Connect the saved execution mode to a workspace policy preview that explains routine, milestone and paid-action behavior without starting workers.
- [x] Use directed-cycle detection for dependency plans so a queued chain waiting on an active prerequisite is not falsely labelled as a cycle.
- [x] Expose a read-only project execution preview through the authenticated MCP server, combining the saved execution mode, dependency waves and ChatGPT-only claim candidates without starting workers.
- [x] Persist owner-scoped execution sessions and append-only session events; start sessions from dependency previews, enforce testing/approval checkpoint acknowledgements and support explicit cancellation without starting workers.
- [x] Bind task leases to an approved execution session and its current dependency wave; enforce owner/project scope, lease renewal and expiry recovery, prevent legacy unscoped claim/result paths from bypassing session scope, and atomically release outstanding claims on cancellation.
- [x] Persist the fixed task set approved at session start and advance to the next dependency-ready wave only after every task in the active wave is complete or cancelled.
- [x] Automatically pause between waves for the selected testing/approval checkpoint mode, record wave/status history, and complete sessions only when their planned tasks are terminal.
- [x] Add an on-demand MCP task picker that claims the highest-priority eligible ChatGPT task in the current wave using row-level locking; no worker/model/provider is started.
- [x] Provide a bounded, lease-checked MCP work packet for a claimed session task, including project memory, requirements, decisions, dependency state, artifact names and current source-file manifest; redact credential-shaped task-input fields and omit private storage locators.
- [x] Add an MCP source-file reader bound to the task's current session lease and wave; PostgreSQL validates ownership and expiry against its own clock, restricts credential-file paths, and returns bounded source windows with common inline secrets redacted.
- [x] Add a one-call ChatGPT orchestration handoff that claims one eligible task from the active session wave, returns a lease-checked work packet and task-specific result contract, and reports waiting states without retry loops or background execution.
- [x] Verify the session-scoped code-task result path end to end: submission enters owner review without writing files, and explicit owner acceptance creates the first versioned project source revision without bypassing other active-wave tasks.
- [x] Bound session task result payloads and enforce mode-aware contracts: text tasks cannot submit code-file bundles, code tasks must submit 1–20 structurally valid bounded files, and unsafe/duplicate paths or oversized results are rejected before owner review.
- [x] Reserve the entire approved task plan from legacy ChatGPT/Lumquo claim tools, including future waves; re-queueing a blocked/review task re-evaluates the plan when dependencies allow.
- [x] Add an owner-facing execution-session panel with saved execution mode, task progress, current-wave details, checkpoint notes, and explicit start/resume/cancel controls.
- [ ] Connect a guarded orchestrator that can invoke available tools, monitor execution, retry failures and reconcile artifacts.
- [ ] Complete YouTube Shorts workflow: reliable research/source attribution, consistent image generation, voiceover, automatic captions, fully assembled edit, thumbnail and upload-ready package.
- [ ] Complete game workflow: real project file management, engine integration, execution, multiplayer testing and release packaging.
- [ ] Complete website/app workflow: implementation, preview test execution, QA and deployment-readiness checks.
- [ ] Add a paired, permission-scoped browser operator with explicit approvals for sensitive actions.
- [ ] Complete bidirectional Lumquo ↔ ChatGPT collaboration with active task invocation, artifact transfer and review.
- [ ] Add authenticated end-to-end tests for project memory, chat context, image artifacts, task dependencies and editor handoff.

### External execution boundaries

- Paid Lumquo task execution remains paused; no worker or sandbox execution is enabled.
- ChatGPT can use the MCP collaboration tools when actively invoked; Lumquo cannot wake this ChatGPT conversation as a permanent background worker.
- Browser operation, voice generation, true AI-video generation and game-engine execution/testing remain unconnected.
- The current video editor and storyboard renderer run locally in the browser; this is not true AI-generated footage.
- Production schema changes, deployment and publishing remain owner-approved actions.

# Image/video provider options — safe foundation

- [x] Add an informational catalogue for Gemini Nano Banana 3, Google Vids, Gemini Omni video API, Kling API and LTX local options.
- [x] Distinguish manual consumer-app use from developer APIs; any consumer-app free allowance is account/plan dependent and is not a free API.
- [x] Keep every listed option disabled by default; paid APIs remain disconnected and cannot receive prompts.
- [x] Mark LTX local generation incompatible with the known 4 GB Radeon RX 580; Lumquo must not use this PC for model inference.
- [x] Add an image/video provider picker with static readiness explanations and manual import handoffs; it does not change active generation routing or make network requests.
- [x] Add a normalized cloud-adapter contract with an intentionally empty adapter registry; no credentials, provider clients or generation calls are present.
- [ ] Implement a server-only provider adapter only after the owner explicitly approves the exact provider and any required billing/credentials.
- [ ] Verify manual image upload and Google Vids clip import in authenticated browser workflows.


# Lumquo as the brain — autonomous creation expansion

The full product direction and acceptance criteria are documented in [docs/AUTONOMOUS_CREATION_VISION.md](docs/AUTONOMOUS_CREATION_VISION.md). This extends, and does not replace, the existing unified project engine, game, website/app, Shorts Factory, editor, provider and MCP collaboration roadmap.

## Autonomous multi-application creation

- [ ] Make Lumquo the central planner, persistent project brain, capability-aware coordinator and QA controller across connected AI models and external applications.
- [ ] Add a capability-aware tool registry with real adapter health, modality, file formats, permissions, credential readiness, quotas and cost classification.
- [ ] Add durable orchestration: invoke permitted tools, exchange versioned artifacts, monitor jobs, handle timeouts/cancellation/retries, create repair tasks and verify acceptance criteria.
- [ ] Add project-scoped permissions, audit logs, user-visible pause/stop controls, approval gates and safe rollback for external tool operations.
- [ ] Keep provider and tool calls disabled until explicitly configured; never silently fall back to a paid service.

## Roblox + Blender autonomous game creation

- [ ] Add a Roblox game blueprint that covers game design, project scaffold, modular Luau scripting, UI, assets, testing, repair cycles and release packaging.
- [x] Implement the first permission-scoped Roblox source-transfer layer in the development branch: owner-approved device pairing, artifact read/write scopes, checksummed companion transfer, and a Studio plugin that imports current scaffold files into mapped services while keeping Script/LocalScript copies disabled.
- [ ] Verify the plugin in real Roblox Studio against a paired non-production project; then add safe project inspection, full hierarchy management, asset import, play-test control and Output-log retrieval through verified Studio capabilities.
- [x] Implement the first permission-scoped Blender primitive scene-plan bridge in the development branch (runtime verification remains pending).
- [ ] Expand Blender integration to model/scene creation, custom meshes, materials, UVs, rigging, animation and validated exports.
- [ ] Transfer Blender source files and validated exports into versioned Lumquo project artifacts and the Roblox project.
- [ ] Add automated Luau/static checks, server/client play tests, multiplayer tests where supported, failure diagnosis and bounded repair loops.
- [ ] Produce a complete editable Roblox/Blender project package and test report; keep public publishing and live updates approval-gated.
- [ ] Enforce legitimate-development-only safeguards: no exploit scripts, cheats, executors, anti-cheat bypasses or unauthorized game manipulation.

## Expanded Video Studio + Editor

- [ ] Unify Video Studio, project assets, storyboard, browser editor and export around a versioned editable video-project/timeline format.
- [ ] Add research/source attribution, production briefs, shot lists, scene continuity and per-scene regeneration/revision.
- [ ] Add capability-aware image, video, voiceover, music and sound-effect generation/import with explicit free/paid/manual distinctions.
- [ ] Add a multi-track non-destructive editor with undo/redo, autosave/recovery, keyframes, transitions, speed controls, waveform, audio mixing/ducking, captions and title/overlay tracks.
- [ ] Add AI-assisted edit proposals that are reviewable, reversible and never overwrite approved edits without consent.
- [ ] Add platform presets, preview/safe areas, reliable rendering/export, editable project packages and export QA.
- [ ] Verify complete end-to-end workflows with representative media on supported browsers/devices before claiming professional editing/rendering support.

## Cross-workflow acceptance and rollout

- [ ] Demonstrate one complete Roblox vertical slice from natural-language brief through Blender asset creation, Studio assembly, scripts, play testing, repair and editable delivery.
- [ ] Demonstrate one complete video vertical slice from brief/research through assets, narration/captions, timeline edit, render and editable delivery.
- [ ] Add authenticated E2E coverage for connector pairing, permission boundaries, cancellation, retries, audit history, artifact revisions and recovery.
- [ ] Keep paid execution, provider billing, production deployment, public publishing and destructive external actions disabled until separately approved.


## Roblox Studio bridge — current status (December 2026)

- [x] Project-scoped Luau source transfer with path/class/destination validation and disabled Script/LocalScript imports.
- [x] Opt-in capture of new Studio Output errors and warnings; capture is manually started/stopped, bounded to 80 entries / 24 KB, and includes API-key/JWT pattern redaction.
- [x] Explicit upload and local clear controls; uploaded logs become private, versioned project artifacts under the paired device's `artifact:write` permission and are audit-recorded.
- [x] Python companion validation and local endpoint contract tests for valid and invalid playtest log submissions.
- [ ] Verify the plugin and capture against a real, non-production Roblox Studio place; CI cannot emulate Studio runtime behavior.
- [ ] Add a user-started playtest workflow, structured error review, bounded repair proposals and manual approval before applying fixes; publishing remains a separate explicit action.

## Roblox Studio bridge — review preparation

- [x] Add deterministic triage rules for common Output patterns (nil references, missing dependencies, invalid calls, missing members and permission/asset failures).
- [x] Produce bounded, structured diagnostics with investigation steps and explicit human-review requirements; never claim a confirmed root cause or automatic fix.
- [ ] Connect triage reports to private project artifacts and expose them in the workspace.
- [ ] Add model-assisted repair proposals only after a report and relevant source files can be reviewed together; require owner approval and create a new source revision rather than overwriting accepted code.

- [x] Preserve sanitized Studio Output text inside each diagnostic so the owner can inspect the original evidence without exposing common secret patterns.
- [ ] Extract verified script/line references from Studio stack traces and link them to the exact current project-file revision before drafting any code change.

- [x] Resolve explicit Roblox Studio stack frames to a unique current Lumquo Luau file revision and line number; ambiguous or out-of-range references remain unresolved.
- [ ] Turn verified source references into a separate repair proposal artifact with an owner approval gate; no source writes or execution before approval.

- [x] Surface the count of verified source locations on the triage artifact in the project workspace; open the private report for exact file IDs, versions and line numbers.

- [x] Generate a private, versioned Roblox repair-review packet when diagnostics map to exact current source revisions; packet includes diagnostic context and exact file/version/line references, but no patch or source content.
- [ ] Add owner-reviewed, model-assisted unified-diff proposals as separate immutable project-file revisions, with explicit accept/reject controls and no automatic execution.


## Permission-aware project tool routing

- [x] Define a typed registry for project tools with adapter type, real connection status, supported task modes, capabilities, input/output operations, permission class, cost class, authentication requirement, run policy, concurrency limit, timeout, retry policy and verified boundary.
- [x] Mark only lease-checked current-source reads and session-result submission as available for automatic task-session use.
- [x] Keep image generation allowance-bound and user-initiated; keep Roblox Studio and Blender bridges owner-initiated until runtime verification.
- [x] Keep true AI video, voice/audio, browser operation, game-engine execution and external publishing disconnected/disabled until real adapters exist.
- [x] Keep the paid Lumquo worker disabled and prevent any paid/unknown-cost tool from being selected by the task planner.
- [x] Add a pure task compatibility and permission evaluator that returns explicit block reasons rather than silently falling back to another provider.
- [x] Include the selected tool IDs, permitted operations and blocked-tool reasons in each ChatGPT session invocation; planning never dispatches an adapter.
- [x] Rename the execution limit to tasks_per_invocation so it cannot be confused with a session-wide concurrency guarantee.
- [x] Add tests for output-mode compatibility, authentication, paused sessions, allowance-bound generation, unconnected adapters, owner-initiated desktop bridges and paid-worker blocking.


## Session task-result reconciliation

- [x] Add a pure structural preflight for text and code task results with bounded JSON size and summary validation.
- [x] Check code-result mode, 1–20 file count, safe project-relative paths, case-insensitive duplicate names and UTF-8 content size before submission.
- [x] Compare code proposals with the current project-file manifest and report new files versus new immutable revisions without exposing source content.
- [x] Block case-only collisions with existing project files and incomplete current-file manifests.
- [x] Add a read-only MCP reconciliation tool that requires a running session and current ChatGPT task lease.
- [x] Run the same preflight inside the session-result submission tool; do not call the database RPC when structural issues are found.
- [x] Keep PostgreSQL RPC validation authoritative and preserve the owner-review gate; the preflight never submits, accepts or writes project files.
- [x] Add tests for safe paths, traversal, reserved folders, duplicate names, case collisions, output mode, file count, UTF-8 size, manifest completeness, summaries and bounded JSON.




## Owner review and dependency-wave lifecycle

- [x] Verify that submitting a task result transitions it to owner review without advancing the current wave.
- [x] Verify that owner rework requeues the reviewed task without adding a ChatGPT claim event or spending a retry attempt.
- [x] Verify that a reworked task's next submission still requires owner review.
- [x] Verify that only explicit owner acceptance completes the prerequisite and advances the session to its dependent task, with append-only wave history.

## Workspace retry-aware session status panel

- [x] Add an authenticated read-only workspace action to retrieve the latest session progress by session ID.
- [x] Scope session, task and append-only claim-event queries to the signed-in project owner, selected project and planned task IDs.
- [x] Reuse the shared progress summarizer for completed/resolved totals, task states, leases, review queues, retry budget and next action.
- [x] Display ChatGPT-ready, active, review, blocked and owner-intervention counts in the Studio execution-session panel.
- [x] Show per-current-wave claim attempts, attempts remaining, expired leases and owner-action state.
- [x] Refresh status as workspace task/session activity changes and safely surface unavailable status data without executing tasks.

## Whole-plan execution status reporting

- [x] Summarize whole-plan task totals, completion percentage, remaining work and current-wave size from the persisted session plan.
- [x] Derive per-task claim attempts and attempts remaining from append-only ChatGPT claim events scoped to the current session.
- [x] Report task status counts, active and expired leases, queued assignments, owner-review items and suggested next action.
- [x] Distinguish ordinary prerequisite-blocked tasks from tasks blocked after exhausting the three-claim retry limit.
- [x] Scope the read-only status endpoint to the authenticated project owner and bound task/event queries.
- [x] Add regression coverage for progress, session isolation, lease expiry, retry exhaustion, dependency blocks, review waits and paused/empty sessions.

## Bounded execution-session retries

- [x] Add an append-only, session-scoped three-claim retry budget without a client-editable attempt counter.
- [x] Requeue an explicitly reported failed attempt only while the budget remains; block exhausted tasks for owner intervention.
- [x] Apply the same retry limit to expired leases, audit every retry/recovery, and recover expired leases once before the next task claim.
- [x] Test retry success paths, exhaustion, blocked-task claim rejection and authenticated-only failure reporting in PostgreSQL 17.

## DeepSeek V4.1 Flash provider mapping

- [x] Verify the official DeepSeek V4.1 Flash release/update and exact API alias (`deepseek-flash` serving `DeepSeek-V4.1-Flash-1214`).
- [x] Record official API base URL, vision/tool-call support, context/output limits and current peak/off-peak token pricing.
- [x] Add a text-model provider catalogue entry for future evaluation, marked paid API, disconnected, not selectable in Chat and not allowed as an automatic fallback.
- [x] Add tests proving the DeepSeek candidate cannot enter Lumquo's active or free-only model routes.
- [x] Keep provider credentials, account balance, paid API use and model activation untouched; free consumer-app access is not represented as a free developer API.


# Game Mod Manager — free-first desktop workflow

The detailed product and security contract is in [docs/GAME_MOD_MANAGER_DESIGN.md](docs/GAME_MOD_MANAGER_DESIGN.md). The first target is 7 Days to Die, with solo and multiplayer support; other games are added only through verified game-specific adapters.

- [x] Define typed game/mod/dependency/archive-entry contracts and a truthful capability entry; local installation remains explicitly not connected.
- [x] Add pure validation for archive paths, symlinks, traversal, reserved device names, expanded-size/file-count limits, duplicate paths and destination allowlists.
- [x] Add deterministic dependency, game-version, conflict and client/server compatibility analysis with confirmed/warning/incompatible states.
- [x] Add bounded Steam library discovery for 7 Days to Die via App ID 251570 and Steam's app manifest/libraryfolders metadata; do not accept arbitrary cloud-supplied game paths.
- [x] Add a loopback-only Game Mod Manager API to the paired desktop companion with exact-origin CORS, local token, Steam installation IDs and bounded ZIP streaming for preview/install/uninstall.
- [x] Add the Lumquo Integrations UI for Steam discovery, read-only inventory, ZIP dry-run plans, install confirmation, managed install listing and safe uninstall confirmation (local companion required).
- [ ] Complete authenticated local-browser and real 7 Days to Die tests before marking installation as available.
- [x] Add dry-run install previews showing exact files, destinations, conflicts and backup requirements before any write (ZIP inspection only; no extraction or installation).
- [x] Implement staged, bounded ZIP installation for 7 Days to Die with an explicit interactive approval phrase, external backups, checksummed file staging, an install manifest and rollback on failure.
- [x] Add safe uninstall limited to Lumquo-owned install manifests, verifying installed and backup hashes before restoring/removing, with per-install confirmation and rollback.
- [x] Add user-supplied client/server manifest comparison and multiplayer compatibility reports for pasted JSON; unknown or inconsistent execution-side metadata is reported as a warning, and no remote server is inspected or changed.
- [x] Add a curated source directory for the official community forum and established third-party catalogues; retain manual user-selected downloads because Nexus API access requires user credentials and source terms must be respected.
- [ ] Add authenticated and real-device tests before marking local installation as available.
- [ ] Expand to other games one verified adapter at a time; no arbitrary shell or unrestricted filesystem access.

Cost policy: core file management and diagnostics must work without paid AI providers. Paid catalogues/APIs remain disabled; no surprise charges or automatic paid fallback. The cloud app alone cannot access local Steam files; desktop companion implementation and real-device verification are required.

- [x] Hardened failed-install rollback to re-verify original backup checksums before and after restoration; tampered backups now trigger a recovery-required record rather than overwriting the live game file. Added a regression test for backup tampering during a partial install failure.

- [x] Make the tampered-backup rollback regression deterministic by targeting the exact first replacement backup; reject symlink, reparse-point and non-regular backup files during recovery, with a regression test for symlink substitution.

- [x] Bound managed-install history directory enumeration itself (1,000 entries) before sorting or loading manifests, with regression coverage against oversized local state folders.

- [x] Harden managed-install manifest loading against path replacement between metadata validation and open: compare file identity with the opened descriptor and cap reads at 1 MiB plus one byte; add an uninstall regression test that swaps the manifest path before open.

- [x] Apply opened-file identity verification to read-only ModInfo.xml inspection as well as install manifests; add a regression test for a metadata path replaced between lstat and open.

- [x] Validate each installer state-directory component before creating install records or backups; reject symlink/reparse-point parents and test that a pre-existing state-folder symlink cannot redirect writes.

- [x] Make failed-install cleanup conditional on Lumquo having created the install state folder, and revalidate the state path before removing it so a failed symlink check cannot trigger cleanup through a linked parent.
- [x] Add a deterministic regression test with a fixed install ID proving failed state-path validation preserves pre-existing external data behind a symlinked parent.
- [x] Read Steam VDF/appmanifest metadata through bounded opened descriptors with file-identity checks; add path-swap regression tests for both metadata files.
- [x] Verify that the local bridge rejects actual requests from untrusted and null Origins even when the caller presents the valid local token.
- [x] Bind ZIP preview, staging and checksum reads to checked regular-file descriptors, with a path-swap regression test for the selected archive.
- [x] Reject Windows path aliases such as trailing-dot/space segments and reserved device names across archive paths, relative mod paths and Steam app-manifest install-directory names.
- [x] Run the complete desktop companion/Game Mod Manager Python suite on a native Windows runner in addition to the existing Linux quality checks.
- [x] Allow Windows 8.3 short-path aliases when the path components are real directories, while continuing to reject symlink and reparse-point components; normalize Steam path test expectations to resolved paths.
- [x] Apply short-path-safe component validation to non-existent installer state paths as well as existing Steam/game/archive paths; fix ModInfo swap-test matching for canonical Windows paths. The Windows CI follow-up also normalizes the managed-manifest swap-test path comparison.
- [x] Re-check every parent component before and after sensitive file opens and bind the opened descriptor to the post-open path identity; add a regression test that swaps the ZIP's parent folder for a symlink during open.
- [x] Replace path-based backup/snapshot copies with checked-descriptor copies into exclusive new files, validating destination parents and identities before and after the write.
- [x] Link the Windows companion setup, clone and troubleshooting guide directly from the Game Mod Manager connection panel.
- [x] Require the desktop companion URL to be a bare HTTPS site origin, rejecting credentials, paths, query strings, fragments, whitespace/control characters and invalid ports. Normalize hostnames through IDNA, lowercase them, and omit the default HTTPS port so configured origins match browser serialization.
- [x] Connect installed ModInfo dependency declarations to the local inventory; match case-insensitive folder/internal/display-name aliases and report missing or ambiguous matches. Declared dependency versions are displayed but deliberately not treated as verified compatibility.
- [x] Add ZIP upload-boundary regression tests for strict content type/transfer encoding, missing or malformed lengths, the 1 GiB ceiling, exact-length streaming and cleanup after truncated uploads.
- [x] Surface install and uninstall rollback-required records after refresh, using bounded safe local reads and sanitized filenames; expose a manual-review-only warning in the Game Mod Manager. Tests cover both the filesystem scanner's 51st sentinel and the bridge's 50-item response/truncation flag. Scan all entries within the 1,000-folder history bound and stop only after enough records are found to signal truncation.
- [x] Allow the user to draft the client-side multiplayer manifest from locally detected ModInfo.xml metadata, preserving unknown versions and leaving all execution-side classifications unknown for manual review.
- [x] Treat the `unknown` version sentinel as unverified during client/server comparison, not as a concrete version mismatch; show this separately from confirmed version differences.
- [x] Inspect bounded ModInfo.xml metadata directly from the selected ZIP during preview; display mod name, version and declared dependencies before approval, with oversized or unreadable metadata marked unknown and capped lists clearly reported.
- [x] Compare ZIP-declared dependency names with the selected installation's readable mod inventory and other mods in the same ZIP; distinguish installed, included, missing and ambiguous matches without claiming version compatibility.

# Scheduled development verification — January 2, 2027

- Verified draft PR #7 remains open, mergeable, draft and unmerged. Its head is `fcbece9b16f6c4b38f6281bfd1ed69e946c0645b` on `feature/project-blueprints-orchestrator`.
- Verified the exact-head GitHub Actions Quality workflow run #1199 (push, run ID `53099230950`) completed successfully. Both jobs passed: Windows desktop companion/Game Mod Manager tests and the main quality job, including PostgreSQL 17 migration validation, Blender contracts, Supabase MCP type-check, Prettier, lint, Vitest, production build and strict application TypeScript.
- Verified the exact-head Vercel deployment `dpl_628W8Qmy3JWxGsHB3UNPidvGu3XE` is `READY`, sourced from this branch and exact commit. It is a preview deployment (`target: null`); no production alias was changed.
- Rechecked the creative provider selector and its public Pollinations Classic boundary. The free public image option is explicitly user-triggered, rate-limited to one image per 45 seconds per IP, sends prompts to the external provider and includes the Pollinations wordmark. Paid/metered API entries remain informational, disconnected and disabled.
- Google Vids remains a manual consumer-app workflow with manual export/import; this is not a Lumquo API integration. The storyboard renderer is not true AI-generated footage. No true AI-video provider adapter is connected, so the one-time December 28 test-video request was not attempted and no video allowance was consumed.
- Rechecked the connected Lumquo workspace: the collaboration project exists; the prior ChatGPT handshake task is already in owner review, and no new task is queued for ChatGPT. No task was claimed or changed.
- No application code was changed in this verification pass. No provider, image/video allowance, paid worker, sandbox, credential, production resource or user account setting was accessed or changed.
- Remaining blockers: true AI-video generation requires a verified zero-cost provider/API path; authenticated browser end-to-end testing and real Roblox Studio/Blender runtime testing remain outstanding. Paid provider execution, always-on workers, browser automation, voice generation and game-engine testing remain disconnected or unverified.
