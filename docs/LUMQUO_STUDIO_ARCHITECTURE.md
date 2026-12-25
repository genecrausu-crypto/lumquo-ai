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
2. **Execution tools:** isolated coding workspace, file operations, command runner, tests, artifact previews, Git snapshots and rollback.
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
