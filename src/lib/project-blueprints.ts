export type BlueprintAssignee = "chatgpt" | "lumquo" | "human";
export type BlueprintSpecialistRole =
  | "planner" | "writer" | "researcher" | "designer" | "illustrator"
  | "architect" | "coder" | "audio_producer" | "video_editor"
  | "integrator" | "3d_artist" | "qa" | "publisher" | "builder";
export type BlueprintOutputMode = "text" | "code";
export type ProjectBlueprintId = "youtube_short" | "game_project" | "website_app" | "general_project";

export type BlueprintStep = {
  title: string;
  description: string;
  assigned_to: BlueprintAssignee;
  specialist_role: BlueprintSpecialistRole;
  priority: number;
  output_mode: BlueprintOutputMode;
  dependsOn: number[];
};

export type ProjectBlueprint = {
  id: ProjectBlueprintId;
  label: string;
  summary: string;
  steps: BlueprintStep[];
};

const BLUEPRINTS: Record<ProjectBlueprintId, ProjectBlueprint> = {
  youtube_short: {
    id: "youtube_short",
    label: "YouTube Short Factory",
    summary: "Take one video idea through research, script, storyboard, assets, editing, packaging and final review.",
    steps: [
      {
        title: "Research the topic and audience",
        description: "Research the subject, identify reliable facts, audience expectations and possible angles. Keep factual claims traceable to sources and flag anything that cannot be verified. Deliver a concise research brief with source links.",
        assigned_to: "chatgpt",
        specialist_role: "researcher",
        priority: 5,
        output_mode: "text",
        dependsOn: [],
      },
      {
        title: "Choose the creative angle and opening hook",
        description: "Use the research brief to propose a clear point of view, audience promise and three opening hooks. Recommend one direction and explain why it suits a short-form video.",
        assigned_to: "chatgpt",
        specialist_role: "planner",
        priority: 5,
        output_mode: "text",
        dependsOn: [0],
      },
      {
        title: "Write the narration script",
        description: "Write a concise short-form script with one scene per line, narration only. Include a strong opening, clear progression and memorable ending. Keep it within the duration specified in the project brief and avoid unsupported facts.",
        assigned_to: "chatgpt",
        specialist_role: "writer",
        priority: 5,
        output_mode: "text",
        dependsOn: [1],
      },
      {
        title: "Create the storyboard and visual prompts",
        description: "Turn every narration line into a scene specification with visual description, framing, motion, mood, on-screen text and a complete image prompt. Define a reusable visual style so scenes remain consistent.",
        assigned_to: "chatgpt",
        specialist_role: "designer",
        priority: 4,
        output_mode: "text",
        dependsOn: [2],
      },
      {
        title: "Produce and review scene visuals",
        description: "Create one approved visual asset per storyboard scene using an available image-generation tool. Keep subject, palette and visual style consistent. Save the original assets in the project and record which scene each asset belongs to. This is a manual/integration-dependent step until the asset pipeline is connected.",
        assigned_to: "human",
        specialist_role: "illustrator",
        priority: 4,
        output_mode: "text",
        dependsOn: [3],
      },
      {
        title: "Prepare narration, captions and sound plan",
        description: "Prepare timed captions from the approved script, a voiceover-ready narration file and a sound-effects/music cue sheet. Do not claim that audio has been generated until an audio provider is connected and an actual audio file exists.",
        assigned_to: "human",
        specialist_role: "audio_producer",
        priority: 3,
        output_mode: "text",
        dependsOn: [2],
      },
      {
        title: "Assemble the edit and render a video",
        description: "Arrange the approved scene assets, narration, captions and timing in the available video editor. Record whether the output is a storyboard/slideshow or true generated video. Export a playable draft and preserve editable project assets. This step requires the connected editor/render pipeline and may remain manual.",
        assigned_to: "human",
        specialist_role: "video_editor",
        priority: 3,
        output_mode: "text",
        dependsOn: [4, 5],
      },
      {
        title: "Prepare thumbnail and publishing package",
        description: "Create thumbnail concepts and an image prompt, plus title options, description, relevant hashtags and a pinned-comment draft. Do not upload or publish.",
        assigned_to: "chatgpt",
        specialist_role: "publisher",
        priority: 3,
        output_mode: "text",
        dependsOn: [6],
      },
      {
        title: "Perform final quality review and export checklist",
        description: "Review factual accuracy, pacing, captions, audio levels, image consistency, aspect ratio and export completeness. List any remaining defects and confirm the exact deliverables present. Publishing remains an owner-approved action.",
        assigned_to: "human",
        specialist_role: "qa",
        priority: 5,
        output_mode: "text",
        dependsOn: [7],
      },
    ],
  },
  game_project: {
    id: "game_project",
    label: "Game Development",
    summary: "Plan a game, create its architecture and code proposals, specify Blender assets, assemble in the target engine, then test and package the release.",
    steps: [
      {
        title: "Write the game design brief",
        description: "Define the core player fantasy, gameplay loop, target platform, audience, session length, progression, monetization constraints and a realistic first milestone. Separate must-have features from later ideas.",
        assigned_to: "chatgpt",
        specialist_role: "planner",
        priority: 5,
        output_mode: "text",
        dependsOn: [],
      },
      {
        title: "Design the technical architecture",
        description: "Break the game into systems, define data ownership, client/server boundaries, object hierarchy, save-data needs, dependencies and interfaces. For Roblox, use Luau and server-authoritative gameplay where appropriate.",
        assigned_to: "chatgpt",
        specialist_role: "architect",
        priority: 5,
        output_mode: "text",
        dependsOn: [0],
      },
      {
        title: "Create the core project foundation",
        description: "Produce a coherent set of source-file proposals for the project foundation. Return output with mode: \"code\" and a files array of { path, content } entries. Use safe relative paths only (no absolute paths, '..', drive letters or control characters), up to 20 files, each under 128 KB. Include exact setup instructions. Do not execute code or claim it was tested.",
        assigned_to: "chatgpt",
        specialist_role: "coder",
        priority: 5,
        output_mode: "code",
        dependsOn: [1],
      },
      {
        title: "Implement the first gameplay systems",
        description: "Generate the highest-priority gameplay systems as complete source-file proposals. Return output with mode: \"code\" and a files array of { path, content } entries. Use safe relative paths only and keep each file under 128 KB. Follow the accepted architecture and existing project conventions. Include validation, error handling and exact setup instructions. Do not claim that scripts were run in the target game engine.",
        assigned_to: "chatgpt",
        specialist_role: "coder",
        priority: 5,
        output_mode: "code",
        dependsOn: [2],
      },
      {
        title: "Define the visual style and asset list",
        description: "Create the art direction, UI direction, asset inventory and per-asset specifications. Identify which assets can be generated with connected image tools and which require manual modelling or engine work.",
        assigned_to: "chatgpt",
        specialist_role: "designer",
        priority: 3,
        output_mode: "text",
        dependsOn: [1],
      },
      {
        title: "Create the Blender asset production plan",
        description: "Turn the approved art direction into a Blender-ready asset list with dimensions, scale, topology/detail targets, materials, UV needs, rigging/animation requirements and export settings. Group assets into reusable modular pieces and identify which need source .blend files plus engine-ready exports. This is a specification only until a permission-scoped Blender connector is available.",
        assigned_to: "chatgpt",
        specialist_role: "3d_artist",
        priority: 4,
        output_mode: "text",
        dependsOn: [4],
      },
      {
        title: "Create and validate Blender assets",
        description: "Create or revise the specified models, materials, UVs, rigs and animations in Blender; preserve editable .blend source files and produce validated exports for the target engine. Record scale, origin, naming and material conventions. This requires a connected Blender environment; do not claim assets were created or validated without actual files and evidence.",
        assigned_to: "human",
        specialist_role: "3d_artist",
        priority: 3,
        output_mode: "text",
        dependsOn: [5],
      },
      {
        title: "Integrate assets and assemble the playable scene",
        description: "For Roblox, import approved Blender exports into the user's authorized Roblox Studio project, place assets in the correct hierarchy, connect Luau scripts and UI, configure the scene and save a runnable project. This requires a real permission-scoped Studio integration or an explicitly performed manual step; generated code alone is not engine assembly.",
        assigned_to: "human",
        specialist_role: "integrator",
        priority: 3,
        output_mode: "text",
        dependsOn: [3, 6],
      },
      {
        title: "Create the test plan and resolve defects",
        description: "Prepare functional, multiplayer, performance, security and regression test cases. Record reproducible defects and verify fixes in the actual game engine. Do not mark runtime tests passed without evidence.",
        assigned_to: "human",
        specialist_role: "qa",
        priority: 5,
        output_mode: "text",
        dependsOn: [7],
      },
      {
        title: "Prepare the release package",
        description: "Prepare editable source files, engine-ready assets, release notes, screenshots checklist, configuration checklist, privacy/safety review and platform publishing steps. Publishing requires explicit owner approval.",
        assigned_to: "human",
        specialist_role: "publisher",
        priority: 2,
        output_mode: "text",
        dependsOn: [8],
      },
    ],
  },
  website_app: {
    id: "website_app",
    label: "Website / App Builder",
    summary: "Turn a product idea into requirements, architecture, implementation proposals, QA and release preparation.",
    steps: [
      {
        title: "Define product requirements and user journeys",
        description: "Clarify the target users, problem, key workflows, must-have capabilities, success criteria and out-of-scope items. Produce a concise product requirements brief.",
        assigned_to: "chatgpt",
        specialist_role: "planner",
        priority: 5,
        output_mode: "text",
        dependsOn: [],
      },
      {
        title: "Design the system architecture",
        description: "Specify frontend, backend, data model, authentication, integrations, permissions, error states and deployment architecture. Identify risks and required secrets without requesting or exposing credentials.",
        assigned_to: "chatgpt",
        specialist_role: "architect",
        priority: 5,
        output_mode: "text",
        dependsOn: [0],
      },
      {
        title: "Create the interface and design specification",
        description: "Define the page map, navigation, responsive layouts, component inventory, visual style, accessibility requirements and key interaction states.",
        assigned_to: "chatgpt",
        specialist_role: "designer",
        priority: 4,
        output_mode: "text",
        dependsOn: [0],
      },
      {
        title: "Generate the application foundation",
        description: "Produce complete source-file proposals for the agreed application foundation. Return output with mode: \"code\" and a files array of { path, content } entries. Use safe relative paths only, no absolute paths or path traversal, up to 20 files and each under 128 KB. Follow existing project conventions, include setup instructions and never claim that proposed code was built or tested.",
        assigned_to: "chatgpt",
        specialist_role: "coder",
        priority: 5,
        output_mode: "code",
        dependsOn: [1, 2],
      },
      {
        title: "Implement the core user workflows",
        description: "Generate the next coherent implementation slice as complete source-file proposals. Return output with mode: \"code\" and a files array of { path, content } entries. Use safe relative paths only, no path traversal, up to 20 files and each under 128 KB. Include loading, empty, error and success states, preserve authentication and per-user data isolation, and explain how to test the changes.",
        assigned_to: "chatgpt",
        specialist_role: "coder",
        priority: 5,
        output_mode: "code",
        dependsOn: [3],
      },
      {
        title: "Prepare regression and acceptance tests",
        description: "Create test cases for the core workflows, permissions, validation, responsive behavior and failure states. Run automated tests only where an execution environment is connected; clearly distinguish written test plans from executed tests.",
        assigned_to: "chatgpt",
        specialist_role: "qa",
        priority: 4,
        output_mode: "text",
        dependsOn: [4],
      },
      {
        title: "Complete release readiness review",
        description: "Check environment configuration, migrations, monitoring, accessibility, security, backups and rollback steps. Do not apply production migrations or publish without explicit owner approval.",
        assigned_to: "human",
        specialist_role: "publisher",
        priority: 3,
        output_mode: "text",
        dependsOn: [5],
      },
    ],
  },
  general_project: {
    id: "general_project",
    label: "General Project",
    summary: "A flexible discovery-to-delivery plan for projects that do not fit a specialized template.",
    steps: [
      {
        title: "Understand the goal and constraints",
        description: "Turn the project brief into a clear problem statement, audience, desired outcome, constraints and measurable acceptance criteria. Identify missing decisions as explicit assumptions.",
        assigned_to: "chatgpt",
        specialist_role: "planner",
        priority: 5,
        output_mode: "text",
        dependsOn: [],
      },
      {
        title: "Create the project plan and work breakdown",
        description: "Define milestones, deliverables, risks, dependencies and a practical order of execution. Separate work that can be automated from work requiring owner approval or external tools.",
        assigned_to: "chatgpt",
        specialist_role: "planner",
        priority: 5,
        output_mode: "text",
        dependsOn: [0],
      },
      {
        title: "Produce the first deliverable",
        description: "Create the first concrete project artifact or source-file proposal using the available connected capabilities. When producing source files, return them in a files array with exact paths. State all assumptions and do not claim unavailable execution or testing.",
        assigned_to: "chatgpt",
        specialist_role: "builder",
        priority: 4,
        output_mode: "text",
        dependsOn: [1],
      },
      {
        title: "Review quality and close gaps",
        description: "Compare the deliverable against the original acceptance criteria, record defects and missing capabilities, and propose the smallest corrections needed.",
        assigned_to: "chatgpt",
        specialist_role: "qa",
        priority: 4,
        output_mode: "text",
        dependsOn: [2],
      },
      {
        title: "Approve and package the deliverable",
        description: "Collect the final accepted files and assets, prepare handoff notes and identify any action that requires explicit owner approval.",
        assigned_to: "human",
        specialist_role: "publisher",
        priority: 3,
        output_mode: "text",
        dependsOn: [3],
      },
    ],
  },
};

export const PROJECT_BLUEPRINTS = Object.values(BLUEPRINTS);

export function getProjectBlueprint(id: ProjectBlueprintId): ProjectBlueprint {
  return BLUEPRINTS[id];
}

export type InstantiatedBlueprintTask = BlueprintStep & { dependsOn: number[] };

export function instantiateProjectBlueprint(
  id: ProjectBlueprintId,
  projectBrief = "",
): InstantiatedBlueprintTask[] {
  const brief = projectBrief.trim();
  return BLUEPRINTS[id].steps.map((step) => ({
    ...step,
    description: brief
      ? `${step.description}\n\nProject brief (source of truth):\n${brief}`
      : step.description,
    dependsOn: [...step.dependsOn],
  }));
}
