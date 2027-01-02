# Lumquo as the Brain: Autonomous Creation Workflows

## Product direction

Lumquo is the central brain, project memory, planner, coordinator and quality controller. It should turn a user's goal into a finished deliverable by coordinating specialist AI models and external creative/development tools, rather than merely answering with instructions or generating isolated snippets.

The user describes the desired experience as: "Make me a complete Roblox game." Lumquo should plan the game, create and organize assets, write and revise scripts, assemble the project in Roblox Studio, run available tests, inspect failures, repair issues, and prepare a reviewable release package. Blender is one of the external tools in that workflow for 3D modelling, materials, rigging and animation. The same orchestration principle applies to video production and other project types.

This document extends the existing unified project engine roadmap. It does not replace existing project blueprints, Code Mode, task graph, artifact versioning, Shorts Factory, browser editor, or MCP collaboration work.

## Core architecture: Lumquo orchestrates tools

1. **Understand and plan** — convert a natural-language goal into a brief, constraints, acceptance criteria, milestones, task graph, dependencies, and a definition of done. Ask only for decisions that materially affect the result.
2. **Choose capabilities** — select the best available model/tool for each task using a capability registry that records modality, input/output formats, credentials, cost class, quotas, latency, and readiness. Distinguish free public endpoints, user-owned connected apps, paid APIs, and manual-only workflows.
3. **Delegate and coordinate** — assign specialist roles (planner, researcher, game designer, 3D artist, coder, animator, sound designer, editor, QA, publisher) to models and tool adapters. Lumquo remains the coordinator and maintains shared project context.
4. **Exchange real artifacts** — pass structured files and versioned assets between tools, not just chat summaries. Track provenance, source, prompt/settings where appropriate, revision, dependencies, and the task that produced each artifact.
5. **Execute with feedback** — invoke permitted tools, wait for results, inspect outputs, run tests, diagnose failures, create repair tasks and repeat within configured limits.
6. **Verify and deliver** — compare the result against acceptance criteria, report what passed/failed, preserve editable source files, and produce a portable project/export package.
7. **Human control** — show plans, permissions, estimated costs and consequential actions. Require approval before spending money, publishing, deleting/overwriting valuable work, changing account settings, or performing external actions with real-world impact.

Lumquo should never claim an external application is integrated until a real adapter is connected and an end-to-end workflow has been verified. A plan, mock connector, manual handoff, or static provider listing is not an executable integration.

## Roblox game creation: end-to-end target workflow

### Desired user experience

A user can describe a game in ordinary language and choose a target such as Roblox. Lumquo should take responsibility for coordinating the complete creation workflow, keep the user informed, and return a playable, editable Roblox project plus a clear test/release report. The user should not have to manually copy every script between chat and Studio.

### Workflow stages

1. **Game concept and design**
   - Clarify genre, core gameplay loop, player count, progression, art direction, monetization constraints, accessibility and target devices.
   - Produce a game design document, mechanics list, level plan, UI flow, asset list and measurable acceptance criteria.
2. **Project scaffold**
   - Create a versioned project structure, naming conventions, shared configuration, module boundaries and task graph.
   - Keep server-authoritative gameplay logic separate from client presentation and shared modules.
3. **3D assets in Blender**
   - Generate or author a model/scene specification and task list for Blender.
   - Use a real Blender integration (for example, a permission-scoped Blender add-on/bridge using Blender's supported Python automation) to create or modify meshes, materials, UVs, rigs, animations, lighting and exports.
   - Validate scale, naming, polygon/texture budgets, rig compatibility and export formats before handing assets to Roblox Studio.
   - Preserve editable .blend source files and exported assets as versioned project artifacts.
4. **Roblox Studio integration**
   - Build a real, authenticated, permission-scoped Studio connector. Prefer a Studio plugin paired with a local companion/bridge over brittle screen-coordinate automation.
   - The bridge should expose explicit, typed operations for project inspection, file/script creation and updates, asset import, hierarchy inspection, play-test start/stop, output/log retrieval and approved publishing preparation.
   - Transfer scripts and assets into the correct services/instances and preserve a readable project hierarchy.
   - Do not assume Roblox Studio exposes an unrestricted remote API; verify the actual supported plugin/bridge capabilities before marking each operation available.
5. **Script development**
   - Generate modular Luau scripts for gameplay, UI, data, NPCs, networking, tools and systems.
   - Apply static checks and security review. Keep server-side validation authoritative; validate remote events and user input; protect data stores and purchases.
   - Never generate exploit scripts, cheats, executors, anti-cheat bypasses or unauthorized manipulation of other games. This workflow is for legitimate development inside projects the user owns or is authorized to edit.
6. **Build, run and test**
   - Use Studio/available test APIs to run static checks, unit tests and play tests.
   - Test solo and multiplayer/server-client behavior where supported, inspect errors/warnings, validate core gameplay and record reproducible failures.
   - Have Lumquo create repair tasks, revise scripts/assets, rerun affected tests and retain test evidence.
7. **Package and release**
   - Save the complete editable project, scripts, Blender sources, exported assets, design docs, test report and setup instructions.
   - Prepare Roblox publishing metadata and release checklist. Publishing, uploading publicly, monetization changes and live game updates require explicit user approval.

### Required connector boundaries

- Separate adapters for Roblox Studio and Blender, with capability discovery and health checks.
- A local companion/bridge must use explicit user pairing, narrow permissions, authenticated requests, origin checks, request signing or equivalent protection, rate limits, audit logs and a visible pause/stop control.
- No arbitrary shell execution or unrestricted filesystem access. File access is project-scoped and path-validated.
- The user must be able to inspect proposed scripts and diffs, revert versions, and approve sensitive operations.
- If the user's PC is offline, unavailable, or lacks the relevant software, Lumquo should clearly pause the affected tasks or offer a manual handoff. Do not silently pretend cloud access to desktop applications exists.
- Cloud-first AI reasoning and hosted generation remain separate from local desktop execution. Do not use the user's RX 580 4GB for large-model inference.

## Expanded Video Studio and Video Editor

The existing Video Studio, storyboard flow, saved-video panel, browser editor and Shorts package export remain foundations. The target is a complete production workspace that Lumquo can orchestrate from brief to finished, editable video.

### Video Studio: creative production workspace

- Accept a natural-language brief, reference files and target platform/aspect ratio/duration/audience.
- Research factual topics and preserve source URLs and claim-to-source attribution.
- Produce concepts, scripts, narration, shot lists, storyboards and scene-by-scene visual prompts.
- Maintain character, subject, product, location, palette and style continuity across scenes.
- Generate or import images, video clips, music, sound effects and voiceover through capability-aware providers; clearly identify manual imports and disconnected providers.
- Provide per-scene regeneration and revision without losing approved scenes.
- Manage versions, approvals, asset provenance, licensing/source notes and project-level media libraries.
- Create captions/subtitles, translations, title cards, descriptions, thumbnails and platform-specific variants.
- Show a production timeline, missing assets, provider readiness, estimated costs/quotas and project completion status.
- Export a complete editable project package and finished deliverables for supported formats/platforms.

### Video Editor: full editing workspace

- Multi-track timeline for video, image, voice, music, sound effects, captions, titles and overlays.
- Non-destructive editing with undo/redo, autosave, project recovery and version history.
- Precise trimming, splitting, ripple edits, clip ordering, transitions, speed changes, crop/scale/position, keyframes and audio fades/volume.
- Text/title tools, caption timing and styling, waveform display, audio ducking and basic mixing.
- Aspect-ratio and resolution presets for vertical, horizontal and square delivery; safe areas and preview.
- Scene/clip replacement from the Studio asset library while preserving timing and edit decisions.
- Preview playback, render progress, error recovery and export validation.
- Export finished media plus an editable project manifest/timeline so work is not trapped in a flattened video.
- Graceful capability tiers: browser-native editing for supported operations; optional connected render workers for heavier jobs. Do not promise professional codec/render performance until tested on actual browsers/devices.

### AI-assisted editing

Lumquo should be able to propose edits against the user's brief (pacing, cuts, B-roll placement, captions, music cues, transitions and scene duration), explain the proposed changes, apply them to a non-destructive draft, and let the user review or revert them. It must not overwrite approved edits without consent.

## Shared acceptance criteria

A workflow is only complete when:
- Its required external adapters are real, authenticated, permission-scoped and health-checked.
- The complete path has been tested with a representative project, not merely unit-tested in isolation.
- Outputs are saved as versioned, editable project artifacts with provenance.
- Failure, timeout, retry, cancellation and recovery behavior are tested.
- The user can see task status, blockers, approvals, provider/cost boundaries and a final QA report.
- No paid service is invoked unless the owner explicitly enables that provider and approves its billing/credential setup.
- Publishing, public uploads, destructive changes and external account actions remain approval-gated.

## Phased delivery

1. **Orchestration core:** capability-aware tool registry, permission model, durable execution state, retries/cancellation, artifact exchange, audit trail and approval gates. Keep execution disabled until safe.
2. **Roblox/Blender foundations:** define and validate connector contracts; build a minimal Blender bridge and Roblox Studio plugin/companion; test safe project-scoped file/script transfer and read-only inspection first.
3. **Roblox vertical slice:** create a small complete sample game from brief through Blender asset import, Luau scripts, Studio play test, repair cycle and editable export. No public publishing by default.
4. **Video production pipeline:** unify Studio assets, script/storyboard, voice/captions, editor timeline and export around one versioned project format.
5. **AI-assisted editor:** non-destructive edit suggestions, timeline operations, render/export reliability and recovery.
6. **Hardening and expansion:** authenticated E2E tests, multiplayer/game QA, larger video projects, more providers and other creative applications.

## Current reality and non-goals

This is a product target and implementation plan, not a claim that full Roblox Studio or Blender automation is already connected. The development branch now contains an initial permission-scoped Roblox source-transfer layer (paired desktop companion, local API and Studio plugin) and a primitive Blender scene-plan bridge. Neither has completed a real application runtime/end-to-end test yet. Roblox playtesting, Output-log collection, bounded repair loops, full Blender mesh/UV/rig/animation workflows, a general-purpose autonomous tool executor, true AI-video generation and the complete voice/render pipeline remain unimplemented. These must be built and verified before the app can honestly advertise end-to-end autonomous creation.
