export type CapabilityStatus = "available" | "limited" | "not_connected";
export type CapabilityCategory = "core" | "creation" | "execution" | "collaboration";

export type LumquoCapability = {
  id: string;
  name: string;
  category: CapabilityCategory;
  status: CapabilityStatus;
  summary: string;
  boundary: string;
};

export const LUMQUO_CAPABILITIES: LumquoCapability[] = [
  {
    id: "text_chat",
    name: "AI chat and model selection",
    category: "core",
    status: "available",
    summary: "Chat with the configured text models and choose an available model in the composer.",
    boundary: "Availability and response quality still depend on the selected provider, account limits and configured credits.",
  },
  {
    id: "code_mode",
    name: "Code Mode",
    category: "creation",
    status: "available",
    summary: "Generate code, keep it in the conversation and copy or download the result.",
    boundary: "Code generation is not the same as running, compiling, testing or publishing a project.",
  },
  {
    id: "project_workspace",
    name: "Project workspace and memory",
    category: "core",
    status: "available",
    summary: "Store project briefs, target platforms, style guides, structured requirements with acceptance criteria, immutable decisions, tasks, dependencies, private source/document/ZIP uploads, versioned artifacts, source history and portable project ZIP exports.",
    boundary: "Private source/document/ZIP uploads require the project-artifact storage migration on each deployment. ZIP export contains current saved source revisions; it does not mean a project was run or tested in its target engine.",
  },
  {
    id: "shorts_factory",
    name: "YouTube Short Factory",
    category: "creation",
    status: "limited",
    summary: "Save a scene-by-scene script, generate versioned project visuals, export a ZIP package with script/captions/manifest and saved visuals, and hand images to the local video editor or create a drawn storyboard draft.",
    boundary: "Voiceover, automatic audio generation, fully automated timeline assembly and true AI-generated footage are not connected as one pipeline. The ZIP package is editable source material, not a rendered video.",
  },
  {
    id: "project_orchestrator",
    name: "Project task orchestrator",
    category: "collaboration",
    status: "limited",
    summary: "Create project templates, task dependencies, progress views, persistent memory, artifact references, persisted execution sessions, one-call ChatGPT task invocations, permission-aware tool planning and pre-submission task-result reconciliation against the current file manifest.",
    boundary: "Tool planning and result reconciliation are descriptive/preflight only; neither dispatches adapters nor writes files. PostgreSQL revalidates the lease and contract at submission, and owner acceptance is still required to write code proposals. Paid, metered, disconnected, owner-initiated, external and destructive tools remain blocked.",
  },
  {
    id: "project_blueprints",
    name: "Project blueprints and dependencies",
    category: "collaboration",
    status: "available",
    summary: "Create a structured starting task plan for YouTube Shorts, games, websites/apps or general projects.",
    boundary: "Blueprints create tasks and dependency links only. They do not start a paid worker or create the final media/game by themselves.",
  },
  {
    id: "chatgpt_collaboration",
    name: "ChatGPT collaboration through MCP",
    category: "collaboration",
    status: "limited",
    summary: "ChatGPT can claim assigned tasks, retrieve a lease-checked work packet, read current project source revisions under the active lease, and submit text or code proposals for review. Accepted code proposals become versioned project files.",
    boundary: "ChatGPT is not a permanent background worker and cannot be woken by Lumquo automatically in this configuration; its MCP client must be actively invoked.",
  },
  {
    id: "lumquo_task_worker",
    name: "Autonomous Lumquo task worker",
    category: "collaboration",
    status: "limited",
    summary: "The task queue, worker code, usage estimation and reservation helpers exist in the development code.",
    boundary: "Paid worker execution is deliberately disabled. No model call or sandbox run starts from the task board.",
  },
  {
    id: "image_generation",
    name: "Image generation",
    category: "creation",
    status: "available",
    summary: "Generate an individual image in chat or create versioned scene visuals inside a project using the connected image endpoint.",
    boundary: "Each generation uses the account's normal photo allowance. The app does not generate an entire scene set automatically or render those images into true AI video.",
  },
  {
    id: "video_studio",
    name: "Video Studio and editor",
    category: "creation",
    status: "available",
    summary: "Create and edit browser-rendered storyboard/animation projects and export supported edits.",
    boundary: "This is not true AI-generated footage. Voiceover, scene image generation and final Short assembly are not yet one automated pipeline.",
  },
  {
    id: "video_provider_catalog",
    name: "Video provider options",
    category: "creation",
    status: "limited",
    summary: "Track manual, local and cloud video-generation routes with their real connection and hardware requirements.",
    boundary: "The provider catalogue is informational only. No video API is connected or enabled; paid providers remain disabled until the owner explicitly approves costs. The current 4 GB Radeon RX 580 is not suitable for the supported LTX Desktop route.",
  },
  {
    id: "true_video_generation",
    name: "True AI video generation",
    category: "creation",
    status: "not_connected",
    summary: "No verified video-generation provider is connected to the complete project pipeline.",
    boundary: "Do not label a slideshow or drawn storyboard as true AI-generated video.",
  },
  {
    id: "voice_audio",
    name: "Voiceover and audio generation",
    category: "creation",
    status: "not_connected",
    summary: "No verified text-to-speech or audio-generation pipeline is wired into the project workspace.",
    boundary: "Narration, captions and sound cue sheets can be prepared as text, but audio files are not automatically produced.",
  },
  {
    id: "browser_operator",
    name: "Authorized browser operator",
    category: "execution",
    status: "not_connected",
    summary: "No persistent paired browser executor is connected to Lumquo.",
    boundary: "Lumquo cannot currently operate a user's browser, interact with logged-in websites or download assets autonomously.",
  },
  {
    id: "roblox_source_transfer",
    name: "Roblox Studio source transfer",
    category: "execution",
    status: "limited",
    summary: "A paired desktop companion and Studio plugin can transfer current Roblox scaffold Luau files and reviewed script artifacts into Studio, preserving supported service mappings and keeping Script/LocalScript imports disabled.",
    boundary: "Studio plugin runtime and end-to-end transfer are not yet verified. It does not run playtests, collect Output errors, repair projects autonomously, import Blender meshes or publish experiences.",
  },
  {
    id: "game_mod_manager",
    name: "Game Mod Manager",
    category: "execution",
    status: "limited",
    summary: "The Integrations page can connect to the user-started local desktop companion, discover Steam-installed 7 Days to Die copies, inspect mod inventory, preview ZIP installs, install with explicit confirmation and safely uninstall Lumquo-managed mods.",
    boundary: "Requires the desktop companion running locally and a user-initiated loopback connection. Steam Workshop subscription management, authenticated real-device/browser verification and multiplayer server manifest comparison are not complete; Lumquo cloud never receives the ZIP archive or arbitrary local paths.",
  },
  {
    id: "game_engine_execution",
    name: "Game-engine execution and testing",
    category: "execution",
    status: "not_connected",
    summary: "No Roblox Studio, Unity or Godot runtime is connected to the task workspace.",
    boundary: "Generated scripts require import and testing in the actual game engine before they can be called verified.",
  },
  {
    id: "background_orchestration",
    name: "Always-on orchestration",
    category: "execution",
    status: "not_connected",
    summary: "No persistent scheduler is connected to the project task queue.",
    boundary: "Queued work does not continue running after the active process or invocation ends.",
  },
];

export function getCapabilitiesByCategory(category: CapabilityCategory): LumquoCapability[] {
  return LUMQUO_CAPABILITIES.filter((capability) => capability.category === category);
}

export function getCapabilityCounts() {
  return LUMQUO_CAPABILITIES.reduce(
    (counts, capability) => {
      counts[capability.status] += 1;
      return counts;
    },
    { available: 0, limited: 0, not_connected: 0 },
  );
}
