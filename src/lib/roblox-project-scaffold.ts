export type RobloxScaffoldFile = {
  path: string;
  content: string;
};

export type RobloxProjectScaffold = {
  projectName: string;
  files: RobloxScaffoldFile[];
};

function normalizeProjectName(value: string): string {
  for (const character of value) {
    const code = character.codePointAt(0) ?? 0;
    if (code < 32 || code === 127) {
      throw new Error("Project name must contain 1–80 printable characters.");
    }
  }

  const name = value.trim().replace(/\s+/g, " ");
  if (!name || name.length > 80) {
    throw new Error("Project name must contain 1–80 printable characters.");
  }
  return name;
}

/**
 * Creates a minimal, editable Rojo project skeleton.
 * This only returns source-file proposals; it does not write to Roblox Studio,
 * execute Luau, or claim that the project has been tested in-engine.
 */
export function createRobloxProjectScaffold(projectNameInput: string): RobloxProjectScaffold {
  const projectName = normalizeProjectName(projectNameInput);
  const rojoProject = {
    name: projectName,
    tree: {
      "$className": "DataModel",
      ReplicatedStorage: {
        "$className": "ReplicatedStorage",
        Shared: { "$path": "src/shared" },
      },
      ServerScriptService: { "$path": "src/server" },
      StarterPlayer: {
        "$className": "StarterPlayer",
        StarterPlayerScripts: { "$path": "src/client" },
      },
    },
  };

  const files: RobloxScaffoldFile[] = [
    {
      path: "default.project.json",
      content: JSON.stringify(rojoProject, null, 2) + "\n",
    },
    {
      path: "README.md",
      content: [
        "# " + projectName,
        "",
        "A starter Roblox project managed with Rojo.",
        "",
        "## Project layout",
        "",
        "- `src/server`: server-authoritative game logic.",
        "- `src/client`: client presentation and input.",
        "- `src/shared`: shared configuration and types.",
        "",
        "## Open in Roblox Studio",
        "",
        "1. Install a compatible Rojo version and the Rojo Studio plugin.",
        "2. From this directory, run `rojo serve default.project.json`.",
        "3. In Roblox Studio, connect the Rojo plugin to the local server.",
        "4. Review the mapped instances before saving the place.",
        "",
        "This scaffold has not been run or tested in Roblox Studio. No place has been published.",
        "",
      ].join("\n"),
    },
    {
      path: "src/shared/GameConfig.lua",
      content: [
        "-- Shared, non-secret game configuration.",
        "local GameConfig = {}",
        "",
        'GameConfig.Version = "0.1.0"',
        "GameConfig.MaxPlayers = 12",
        "",
        "return GameConfig",
        "",
      ].join("\n"),
    },
    {
      path: "src/server/Bootstrap.server.lua",
      content: [
        "-- Server entry point. Keep authoritative game state on the server.",
        'local ReplicatedStorage = game:GetService("ReplicatedStorage")',
        'local GameConfig = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("GameConfig"))',
        "",
        'print(("[Server] %s starting (v%s)"):format(game.Name, GameConfig.Version))',
        "",
      ].join("\n"),
    },
    {
      path: "src/client/Bootstrap.client.lua",
      content: [
        "-- Client entry point for input, interface and local presentation.",
        'local Players = game:GetService("Players")',
        "local player = Players.LocalPlayer",
        "",
        'print(("[Client] Ready for %s"):format(player.Name))',
        "",
      ].join("\n"),
    },
  ];

  return { projectName, files };
}
