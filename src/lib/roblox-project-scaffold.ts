import { createRobloxObbyBlenderScenePlan } from "@/lib/roblox-obby-blender-plan";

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
 * Creates an editable Rojo starter project with a small server-authoritative
 * obby vertical slice. It returns source proposals only; it does not connect
 * to Roblox Studio, execute Luau, or claim engine validation.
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

  const blenderScenePlan = createRobloxObbyBlenderScenePlan({
    checkpoints: [
      [0, 4, 0],
      [0, 4, 48],
      [24, 4, 96],
      [48, 4, 144],
    ],
    finishPosition: [48, 4, 192],
  });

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
        "A starter Roblox obby project managed with Rojo.",
        "",
        "## Included gameplay slice",
        "",
        "- Server-generated platforms, checkpoints and finish pad.",
        "- Server-owned checkpoint progress and respawn position.",
        "- A simple client HUD updated by a server RemoteEvent.",
        "- Shared configuration for the course layout.",
        "- A Blender add-on v1 scene plan at `blender/obby-blockout.scene.json`.",
        "- The Blender plan mirrors the Roblox course blockout with Y-up to Z-up coordinate conversion.",
        "",
        "## Blender blockout (manual handoff)",
        "",
        "1. Install the Lumquo Scene Builder add-on from `integrations/blender/lumquo_scene_builder.py`.",
        "2. Open Blender and choose `blender/obby-blockout.scene.json` in the Lumquo sidebar.",
        "3. Press Validate & Build Scene, inspect the generated collection, then save your .blend file.",
        "4. This creates a basic blockout only; it does not create detailed art or transfer assets into Roblox Studio.",
        ""
        "",
        "## Project layout",
        "",
        "- `src/server`: authoritative course and player progression logic.",
        "- `src/client`: HUD presentation.",
        "- `src/shared`: shared course configuration.",
        "",
        "## Open in Roblox Studio",
        "",
        "1. Install a compatible Rojo version and the Rojo Studio plugin.",
        "2. From this directory, run `rojo serve default.project.json`.",
        "3. In Roblox Studio, connect the Rojo plugin to the local server.",
        "4. Review the mapped instances and scripts before saving the place.",
        "",
        "This is a source scaffold, not a verified playable release. It has not been run or tested in Roblox Studio. No place has been published.",
        "",
      ].join("\n"),
    },
    {
      path: "blender/obby-blockout.scene.json",
      content: JSON.stringify(blenderScenePlan, null, 2) + "\\n",
    },
    {
      path: "src/shared/GameConfig.lua",
      content: [
        "-- Shared, non-secret game configuration.",
        "local GameConfig = {}",
        "",
        'GameConfig.Version = "0.2.0"',
        "GameConfig.MaxPlayers = 12",
        "GameConfig.PlatformSize = Vector3.new(18, 2, 18)",
        "GameConfig.Checkpoints = {",
        "    Vector3.new(0, 4, 0),",
        "    Vector3.new(0, 4, 48),",
        "    Vector3.new(24, 4, 96),",
        "    Vector3.new(48, 4, 144),",
        "}",
        "GameConfig.FinishPosition = Vector3.new(48, 4, 192)",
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
      path: "src/server/Obby.server.lua",
      content: [
        "-- Builds a simple obby and owns all checkpoint/finish progression.",
        'local Players = game:GetService("Players")',
        'local ReplicatedStorage = game:GetService("ReplicatedStorage")',
        'local Workspace = game:GetService("Workspace")',
        'local GameConfig = require(ReplicatedStorage:WaitForChild("Shared"):WaitForChild("GameConfig"))',
        "",
        'local progressEvent = ReplicatedStorage:FindFirstChild("ObbyProgress")',
        "if not progressEvent then",
        '    progressEvent = Instance.new("RemoteEvent")',
        '    progressEvent.Name = "ObbyProgress"',
        "    progressEvent.Parent = ReplicatedStorage",
        "end",
        "",
        'local course = Workspace:FindFirstChild("LumquoObby")',
        "if course then course:Destroy() end",
        'course = Instance.new("Folder")',
        'course.Name = "LumquoObby"',
        "course.Parent = Workspace",
        "",
        "local function makePad(name, position, color, size)",
        '    local pad = Instance.new("Part")',
        "    pad.Name = name",
        "    pad.Anchored = true",
        "    pad.Size = size or GameConfig.PlatformSize",
        "    pad.Position = position",
        "    pad.Color = color",
        "    pad.TopSurface = Enum.SurfaceType.Smooth",
        "    pad.BottomSurface = Enum.SurfaceType.Smooth",
        "    pad.Parent = course",
        "    return pad",
        "end",
        "",
        "makePad(\"Start\", GameConfig.Checkpoints[1], Color3.fromRGB(70, 170, 95))",
        "local routePoints = table.clone(GameConfig.Checkpoints)",
        "table.insert(routePoints, GameConfig.FinishPosition)",
        "for segment = 1, #routePoints - 1 do",
        "    local startPosition = routePoints[segment]",
        "    local endPosition = routePoints[segment + 1]",
        "    for step = 1, 2 do",
        "        local alpha = step / 3",
        "        local position = startPosition:Lerp(endPosition, alpha) + Vector3.new(0, math.sin(alpha * math.pi) * 3, 0)",
        "        makePad(\"Path_\" .. segment .. \"_\" .. step, position, Color3.fromRGB(145, 155, 170), Vector3.new(12, 2, 12))",
        "    end",
        "end",
        "local checkpointPads = {}",
        "for index, position in ipairs(GameConfig.Checkpoints) do",
        "    if index > 1 then",
        "        local pad = makePad(\"Checkpoint_\" .. index, position, Color3.fromRGB(70, 140, 230))",
        "        checkpointPads[pad] = index",
        "    end",
        "end",
        'local finishPad = makePad("Finish", GameConfig.FinishPosition, Color3.fromRGB(245, 190, 55))',
        'local killPlane = makePad("KillPlane", Vector3.new(24, -18, 96), Color3.fromRGB(80, 80, 80), Vector3.new(180, 2, 260))',
        "killPlane.Transparency = 1",
        "killPlane.CanCollide = false",
        "",
        "local function sendProgress(player, message)",
        "    progressEvent:FireClient(player, player:GetAttribute(\"Checkpoint\") or 1, #GameConfig.Checkpoints, message)",
        "end",
        "",
        "local function moveCharacterToCheckpoint(player, character)",
        "    local root = character:WaitForChild(\"HumanoidRootPart\", 10)",
        "    if not root then return end",
        "    local checkpoint = math.clamp(player:GetAttribute(\"Checkpoint\") or 1, 1, #GameConfig.Checkpoints)",
        "    root.CFrame = CFrame.new(GameConfig.Checkpoints[checkpoint] + Vector3.new(0, 5, 0))",
        "    sendProgress(player, \"Reach the next checkpoint!\")",
        "end",
        "",
        "Players.PlayerAdded:Connect(function(player)",
        '    player:SetAttribute("Checkpoint", 1)',
        '    player:SetAttribute("Wins", 0)',
        "    player.CharacterAdded:Connect(function(character)",
        "        moveCharacterToCheckpoint(player, character)",
        "    end)",
        "end)",
        "",
        "killPlane.Touched:Connect(function(hit)",
        '    local character = hit:FindFirstAncestorOfClass("Model")',
        "    local humanoid = character and character:FindFirstChildOfClass(\"Humanoid\")",
        "    if humanoid then humanoid.Health = 0 end",
        "end)",
        "",
        "for pad, checkpointIndex in pairs(checkpointPads) do",
        "    pad.Touched:Connect(function(hit)",
        '        local character = hit:FindFirstAncestorOfClass("Model")',
        "        local player = character and Players:GetPlayerFromCharacter(character)",
        "        if not player then return end",
        "        local current = player:GetAttribute(\"Checkpoint\") or 1",
        "        if checkpointIndex > current then",
        '            player:SetAttribute("Checkpoint", checkpointIndex)',
        '            sendProgress(player, "Checkpoint saved!")',
        "        end",
        "    end)",
        "end",
        "",
        "finishPad.Touched:Connect(function(hit)",
        '    local character = hit:FindFirstAncestorOfClass("Model")',
        "    local player = character and Players:GetPlayerFromCharacter(character)",
        "    if not player then return end",
        "    if (player:GetAttribute(\"Checkpoint\") or 1) < #GameConfig.Checkpoints then return end",
        '    player:SetAttribute("Wins", (player:GetAttribute("Wins") or 0) + 1)',
        '    player:SetAttribute("Checkpoint", 1)',
        '    sendProgress(player, "Course complete! You finished the obby.")',
        "    if character:FindFirstChild(\"HumanoidRootPart\") then",
        "        character.HumanoidRootPart.CFrame = CFrame.new(GameConfig.Checkpoints[1] + Vector3.new(0, 5, 0))",
        "    end",
        "end)",
        "",
      ].join("\n"),
    },
    {
      path: "src/client/Bootstrap.client.lua",
      content: [
        "-- Client entry point for input, interface and local presentation.",
        'local Players = game:GetService("Players")',
        'local ReplicatedStorage = game:GetService("ReplicatedStorage")',
        "local player = Players.LocalPlayer",
        'local progressEvent = ReplicatedStorage:WaitForChild("ObbyProgress")',
        "",
        'local gui = Instance.new("ScreenGui")',
        'gui.Name = "LumquoObbyHUD"',
        "gui.ResetOnSpawn = false",
        "gui.Parent = player:WaitForChild(\"PlayerGui\")",
        "",
        'local label = Instance.new("TextLabel")',
        "label.Name = \"Progress\"",
        "label.AnchorPoint = Vector2.new(0.5, 0)",
        "label.Position = UDim2.fromScale(0.5, 0.04)",
        "label.Size = UDim2.fromOffset(360, 56)",
        "label.BackgroundColor3 = Color3.fromRGB(24, 34, 52)",
        "label.BackgroundTransparency = 0.12",
        "label.TextColor3 = Color3.new(1, 1, 1)",
        "label.TextScaled = true",
        'label.Font = Enum.Font.GothamBold',
        'label.Text = "Loading obby..."',
        "label.Parent = gui",
        "",
        "progressEvent.OnClientEvent:Connect(function(checkpoint, total, message)",
        '    label.Text = message .. "  |  Checkpoint " .. checkpoint .. "/" .. total',
        "end)",
        "",
      ].join("\n"),
    },
  ];

  return { projectName, files };
}
