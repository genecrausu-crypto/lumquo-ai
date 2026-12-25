# Lumquo Studio: unified AI creation and game-development architecture

## Product goal

Lumquo is the workspace and orchestrator. Users describe an outcome once and stay in Lumquo while its internal specialists collaborate. Do not send users to another AI chat product or require them to manually coordinate providers. External engines, runtimes, model APIs and publishing services may still be connected behind the scenes; Lumquo owns the workflow, project state, approvals and results.

## Core interaction

A user starts a project (for example, a Steam game, Roblox experience, short video or image campaign). Lumquo creates a persistent project workspace with:
- brief, requirements and acceptance criteria;
- task graph with dependencies and parallelizable work;
- project files and generated assets;
- specialist-agent assignments and progress;
- build/test logs, previews and deliverables;
- version history, rollback and explicit approval gates.

The user talks to one Lumquo orchestrator. It delegates work to specialists, merges their outputs, resolves conflicts and reports only verified progress.

## Specialist roles

1. **Director / planner** — converts the request into milestones, architecture, constraints and acceptance tests.
2. **Researcher** — researches APIs, engine versions, licenses, platform requirements and technical unknowns.
3. **Programmer** — writes and refactors application/game code.
4. **Gameplay / systems designer** — implements mechanics, progression, economy, controls and balancing.
5. **Art director / asset generator** — creates concepts, sprites, textures, materials, UI assets and image edits.
6. **3D / animation specialist** — creates or coordinates models, rigs, animation and scene assets where providers support it.
7. **Audio specialist** — creates or coordinates sound effects, voice and music with licensing checks.
8. **Video editor** — assembles clips, generated footage, captions, transitions, audio and vertical exports.
9. **QA / test engineer** — runs tests, launches builds where possible, checks failures and reports reproducible bugs.
10. **Release engineer** — packages artifacts and prepares platform metadata; publishing always requires user approval and valid platform credentials.

These are logical roles, not a promise that ten independent models or services are already configured. The orchestrator may use one model for several roles or fan out to multiple configured providers.

## Execution model

- Build a durable task graph, not a single enormous prompt.
- Run independent tasks concurrently; serialize tasks with dependencies (e.g. agree on interfaces before integration).
- Give each task a scoped workspace/branch and structured input/output contract.
- Use tool calls for real file edits, shell/build/test execution, asset generation and engine integration. Text-only model responses are proposals, not completed actions.
- Integrate through version control, run formatting/typecheck/unit/build tests, and have QA inspect the result.
- If a provider/tool is missing, mark that task blocked and explain the exact missing integration. Never fabricate output or mark it complete.
- Track model/provider, estimated/actual usage and task status. Apply budgets, quotas, cancellation and user confirmation before paid or destructive actions.
- Keep secrets server-side. Enforce per-user project isolation and least privilege.
- Keep all generated code/assets in a persistent project workspace with snapshots and rollback.

## Isolated coding and build runner

Vercel Sandbox is a candidate for the first isolated execution backend because it provides short-lived Firecracker microVMs for untrusted or AI-generated code. The intended first runner should:
- create a fresh, non-persistent sandbox per approved run;
- start with the smallest supported resource allocation and a short timeout;
- default to a deny-all network policy, allowing only narrowly required package registries when dependency installation is explicitly needed;
- never inject Supabase service keys, provider API keys, browser credentials or other production secrets;
- upload only the current project snapshot, execute allowlisted test/build commands, capture bounded logs and output artifacts, then stop the sandbox;
- store the execution result and logs against the task, with user approval required before accepted build outputs replace project artifacts.

**Cost and availability gate:** Vercel's published Sandbox pricing lists Hobby allowances (including 5 active CPU hours/month and 420 GB-hours of provisioned memory) and usage-based Pro rates after the plan's included credit. See [Sandbox pricing and quotas](https://vercel.com/docs/sandbox/pricing). Lumquo must show a cost/usage notice, apply per-run time/resource budgets, and require explicit user confirmation before starting a sandbox. No sandbox has been provisioned for this project and no sandbox execution has been initiated.

## Game development targets

### Roblox
- Generate Luau scripts and Roblox project structure (prefer Rojo-compatible source layout).
- Validate scripts with available static checks/tests; run Studio integration only through an authorized Roblox Studio workflow.
- Do not claim a place was published or tested in Studio unless that action actually happened.
- Roblox account linking, Studio execution and publishing require a dedicated secure integration and explicit approval.

### Steam / PC games
- Start by selecting a suitable engine based on the brief and user constraints: Godot, Unity or Unreal.
- Generate a real engine project, not just code snippets.
- Use an isolated build runner/container with pinned engine/toolchain versions.
- Run automated tests and produce a downloadable build artifact.
- Steam release preparation can generate builds, store assets and metadata, but Steamworks upload/publishing requires user-owned credentials and explicit approval.

## Creative media

- Images: generation and editing are separate operations with saved source/output assets and provenance.
- Video: true video generation requires a configured video provider; editing/shorts additionally need a timeline/rendering pipeline (e.g. FFmpeg-based) for captions, crop, audio and export. A script-to-slideshow renderer is not equivalent to generative video.
- Audio: use licensed/original generation or user-provided assets; store source files and licenses.
- Never imply a capability exists merely because a model can describe how to do it.

## Phased implementation

1. **Foundation:** persistent project workspace, project/task database schema, task graph, status events, file/artifact storage, budgets and approvals.
2. **Execution tools:** isolated coding workspace, file operations, command runner, tests, artifact previews, Git snapshots and rollback. Vercel Sandbox is the candidate runner; integration remains blocked on implementation and per-run budget/approval controls.
3. **Agent orchestration:** planner, coding, design, research and QA specialists; parallel execution with dependency scheduling and merge checks.
4. **Game engines:** begin with one low-friction target (Godot for PC prototype and Rojo/Luau for Roblox source generation); add authorized engine/Studio execution.
5. **Media pipeline:** image generation/editing; then real video generation and FFmpeg editing/shorts; then audio and 3D/animation providers.
6. **Release:** signed builds, platform packaging, Steamworks/Roblox publishing workflows with explicit user approval.

## Honest status language

Use exactly these distinctions:
- **Completed and verified:** tool ran and output was checked.
- **Completed, not yet verified:** tool returned success but output has not been independently checked.
- **In progress:** work has actually started and has a tracked task.
- **Blocked:** required provider, credential, permission or runtime is absent.
- **Planned:** not implemented.

Never say an AI model can create, edit, run, test, publish or export something unless the corresponding connected tool/provider and workflow exist. Model selection alone does not provide these capabilities.


## Autonomous browser and desktop operations

Lumquo should provide a first-class browser operator so users can state an outcome and Lumquo performs the authorized steps. The browser operator should use an isolated, observable browser session (for example, Playwright/Chromium in a sandboxed worker), with:
- Google/web search, navigation, page interaction, downloads/uploads and form completion;
- optional user-authorized sign-in through a secure session handoff; credentials and cookies remain encrypted and server-side;
- per-user browser profiles and strict tenant isolation;
- visible action logs, screenshots/previews, cancellation, timeouts and recovery from page errors;
- domain and action permissions, with least privilege and no access to unrelated local files;
- explicit confirmation before purchases, payments, sending messages, account/security changes, deleting data, publishing, or other consequential actions;
- respect for site terms, robots/access controls and anti-abuse protections. Do not bypass MFA, CAPTCHA, paywalls or access controls; ask the user to complete challenges that require their participation.

The user should not have to manually click through ordinary steps after granting the required access. However, initial account authorization, MFA/CAPTCHA challenges, and high-impact confirmations remain deliberate user approval points. Browser automation is an execution tool, not permission to act on every account or website.

## Bidirectional Lumquo ↔ ChatGPT collaboration

Treat ChatGPT as a first-class collaborator and Lumquo as a first-class tool/workspace—not merely as a one-way model endpoint.

- Lumquo exposes a secure remote MCP/tool interface that ChatGPT can connect to, with OAuth, per-user identity, tenant isolation and scoped tools. Start read-only; add writes behind explicit confirmation and audit logs.
- Lumquo can also invoke ChatGPT through an authorized ChatGPT integration/connector when available. This is separate from using an OpenAI model API for ordinary chat completions.
- Both directions use a shared collaboration protocol: project ID, task ID, brief, acceptance criteria, scoped file references, status, outputs, provenance and approval state.
- Either side can create/delegate tasks to the other, inspect progress, return artifacts and request review. Neither side should impersonate the other or share credentials.
- Support concurrent work. Assign each collaborator a leased task and isolated branch/worktree or artifact namespace; use file locks or optimistic concurrency, interface contracts and merge/review checks to prevent overwrites.
- Keep a durable event log so both sides see task starts, progress, blockers, results and review feedback. The orchestrator integrates completed work and reruns relevant tests.
- A connected ChatGPT tool does not mean ChatGPT is continuously running in the background. Collaboration occurs when the connected app/tool is invoked or an authorized workflow is running; do not promise always-on autonomous ChatGPT activity unless the platform supports it.
- Track model/provider, permissions, token/tool usage and cost budgets. Require approval before paid work, sensitive account actions, destructive changes or external publishing.

## Shared workspace implementation status

The development branch now contains a first database and MCP vertical slice for collaboration:

- Per-user projects and tasks, with task status, assignment, priority, structured inputs and outputs.
- Explicit task dependencies constrained to the same user's project.
- Artifact metadata with private storage-path namespace checks; raw storage paths are not returned by the MCP listing tool.
- Append-only task events for creation, claims, submitted results, dependencies and artifact registration.
- RLS ownership policies on every table; task events are append-only for authenticated users.
- A SECURITY INVOKER SQL function atomically leases queued tasks assigned to ChatGPT, with a bounded 30–3600 second lease.
- MCP tools to list/create projects and tasks, add dependencies, claim a ChatGPT task, submit a result for review, list artifact metadata and inspect task history.
- An authenticated workspace API and Studio board UI to create projects/tasks, assign collaborators, view status and accept or return submitted results. The API uses the user's JWT and RLS rather than a service-role shortcut.
- Versioned per-user project source files with one current version per path, bounded file sizes, path validation and an atomic code-task acceptance function.
- An on-demand coding proposal worker that reads bounded existing project-file context and returns structured complete file contents for human review.

**Execution boundary:** The branch now includes an authenticated, on-demand Lumquo worker for both text and code tasks. For code tasks, it loads a bounded set of the project's current source files, asks the configured low-cost Muso model for a structured set of complete changed files, validates relative paths and size limits, and stores the proposal in the task result. The Studio board previews and lets the owner download each proposed file. Only after the owner explicitly accepts the result does an RLS-protected SECURITY INVOKER database function atomically save versioned project files, mark prior versions non-current, complete the task and append audit events. Text tasks continue to submit ordinary text results for review. Failed runs return to the queue.

This is **project-file generation and versioned persistence**, not yet a full coding sandbox. The worker does not execute shell commands, install packages, run compilers/tests, inspect Git repositories, create Git commits, browse websites, or publish builds. Generated code is not verified until an isolated execution runner is connected. The worker runs only when a user starts a task; it is not a background agent. ChatGPT task claiming remains available only when its connected MCP client is actively invoked. Specialist labels are not active agents until a corresponding worker is connected.

**Status:** source files are committed to the feature branch only. The migration has not been applied to Supabase, and the MCP Edge Function has not been redeployed. The tools will not work against the live service until those steps are reviewed, applied and verified. The current UI integration card is intentionally labelled "In development".

## ChatGPT integration boundary and shared execution model

The current remote MCP connection is directional: ChatGPT can call Lumquo's authenticated tools. It does not let Lumquo invoke the user's active ChatGPT conversation, inspect ChatGPT memories, or read ChatGPT conversation history.

There is a separate official option for using a user's ChatGPT plan to power eligible AI requests inside an app: **Sign in with ChatGPT plan usage**. It uses an OAuth-authorized Responses API token; it is not access to the user's ChatGPT conversation. OpenAI's current documentation makes this available to open-source and locally hosted apps, while paid or remotely hosted apps must request access through OpenAI before offering it. Lumquo is currently a remotely hosted web app, so this route is blocked pending OpenAI approval. Do not implement or advertise plan usage as available before approval.

Keep these paths distinct:

1. **ChatGPT → Lumquo:** ChatGPT connects to Lumquo's MCP server using OAuth and can use the tools allowed by the user's grant.
2. **Lumquo → ChatGPT plan usage:** If OpenAI approves Lumquo's hosted-app integration, users may separately authorize eligible Responses API requests against their ChatGPT plan allowance. This does not grant access to their ChatGPT conversation or memories. Respect the user's app usage limits and never enable credit use or paid fallback automatically.
3. **Local open-source companion:** A separately installed, locally/self-hosted Lumquo agent may be eligible for the open-source Sign in with ChatGPT plan-usage flow, subject to OpenAI's current requirements. Keep tokens protected on the host and connect it to the web workspace with short-lived, per-user authorization.
4. **OpenAI API key:** If plan usage is unavailable or not approved, Lumquo may call an OpenAI model API only when the user separately configures and approves API credentials. API usage is billed separately from a ChatGPT subscription.
5. **Shared task collaboration:** Both sides should use a durable, per-user task and artifact queue. Lumquo can publish scoped tasks and artifacts; ChatGPT can claim or complete them when its MCP client is actively invoked. Lumquo can then consume the returned work, review it and continue execution.

A ChatGPT consumer session is not a background worker that Lumquo can wake up. Continuous autonomous collaboration requires an approved plan-usage integration, a separately deployed agent/runtime, or an API provider. Do not describe a task waiting in the queue as active ChatGPT work.

The shared task protocol must include collaborator identity, task leases/expiry, dependencies, input/output artifact references, version checks, review state, event history and cost/permission metadata. Task writes should be scoped to the authenticated user. External account actions and paid execution remain behind the appropriate approval gates.

## Browser operator design

The first browser bridge should be a local Chrome extension rather than immediately paying for a hosted browser provider:

- One-time extension installation and Lumquo pairing, then Lumquo can issue scoped browser tasks through the shared task queue.
- Use Manifest V3, per-domain optional host permissions, an authenticated device token with revocation, short polling leases and an append-only action log.
- Support Google Search, navigation, page reading, clicking, typing, scrolling, downloads and uploads within domains the user has authorized.
- Do not read/export browser passwords or cookies. Use the user's existing logged-in page session only through normal browser page interaction.
- Hand MFA/CAPTCHA challenges to the user. Require explicit confirmation for purchases, payments, sending messages, account/security changes, deletion and publishing.
- A hosted isolated Chromium worker can be added later for unattended jobs, but it needs separate infrastructure and possibly paid browser capacity. Keep it optional and budget-gated.

This design gives the user a one-time setup rather than requiring them to manually operate the browser for every task. It does not imply the extension exists yet.

## Additional implementation phases

7. **Browser operator:** isolated Chromium/Playwright worker, session authorization, browser action API, screenshots/action history, safe permission model and confirmation gates.
8. **Two-way collaboration:** stabilize Lumquo's remote MCP server for ChatGPT; implement the authorized reverse invocation path for Lumquo; define shared task/artifact contracts, concurrent task leases, event updates and conflict-safe integration.
9. **Joint project workflow:** demonstrate a single project where Lumquo and ChatGPT receive separate scoped tasks concurrently, exchange artifacts/reviews, integrate changes and pass shared acceptance tests.
