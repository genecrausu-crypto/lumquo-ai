--!strict
-- Lumquo Studio Bridge
-- Transfers reviewed source files through the paired desktop companion.
-- It never executes, enables, or publishes imported scripts.

local HttpService = game:GetService("HttpService")
local Selection = game:GetService("Selection")
local StarterPlayer = game:GetService("StarterPlayer")
local LogService = game:GetService("LogService")

local BASE_URL = "http://127.0.0.1:8765"
local SETTINGS_KEY = "localBridgeToken"
local MAX_SOURCE_BYTES = 64 * 1024
local MAX_LOG_ENTRIES = 80
local MAX_LOG_BYTES = 24 * 1024
local MAX_LOG_MESSAGE = 500
local capturedLogs = {}
local capturedBytes = 0
local captureConnection: RBXScriptConnection? = nil
local ALLOWED_SERVICES = {
	ServerScriptService = true,
	ServerStorage = true,
	StarterPlayerScripts = true,
	ReplicatedStorage = true,
}

local toolbar = plugin:CreateToolbar("Lumquo")
local toggleButton = toolbar:CreateButton("LumquoBridge", "Open the Lumquo project bridge", "rbxassetid://4458901886")
toggleButton.ClickableWhenViewportHidden = true

local widgetInfo = DockWidgetPluginGuiInfo.new(
	Enum.InitialDockState.Right,
	false,
	false,
	420,
	680,
	320,
	520
)
local widget = plugin:CreateDockWidgetPluginGuiAsync("LumquoStudioBridge", widgetInfo)
widget.Title = "Lumquo Studio Bridge"

local root = Instance.new("Frame")
root.Name = "Root"
root.Size = UDim2.fromScale(1, 1)
root.BackgroundColor3 = Color3.fromRGB(28, 30, 36)
root.BorderSizePixel = 0
root.Parent = widget

local padding = Instance.new("UIPadding")
padding.PaddingTop = UDim.new(0, 12)
padding.PaddingBottom = UDim.new(0, 12)
padding.PaddingLeft = UDim.new(0, 12)
padding.PaddingRight = UDim.new(0, 12)
padding.Parent = root

local layout = Instance.new("UIListLayout")
layout.Padding = UDim.new(0, 8)
layout.SortOrder = Enum.SortOrder.LayoutOrder
layout.Parent = root

local function label(text: string, height: number, order: number): TextLabel
	local item = Instance.new("TextLabel")
	item.Size = UDim2.new(1, 0, 0, height)
	item.BackgroundTransparency = 1
	item.TextColor3 = Color3.fromRGB(235, 238, 245)
	item.TextXAlignment = Enum.TextXAlignment.Left
	item.TextYAlignment = Enum.TextYAlignment.Center
	item.TextWrapped = true
	item.Font = Enum.Font.Gotham
	item.TextSize = 12
	item.Text = text
	item.LayoutOrder = order
	item.Parent = root
	return item
end

local function button(text: string, order: number, callback: () -> ()): TextButton
	local item = Instance.new("TextButton")
	item.Size = UDim2.new(1, 0, 0, 32)
	item.BackgroundColor3 = Color3.fromRGB(52, 94, 160)
	item.TextColor3 = Color3.new(1, 1, 1)
	item.Font = Enum.Font.GothamSemibold
	item.TextSize = 12
	item.Text = text
	item.LayoutOrder = order
	item.Parent = root
	item.Activated:Connect(callback)
	return item
end

label("Connect to your paired Lumquo desktop companion. The local token stays in Studio plugin settings.", 42, 1)

local tokenBox = Instance.new("TextBox")
tokenBox.Size = UDim2.new(1, 0, 0, 34)
tokenBox.BackgroundColor3 = Color3.fromRGB(42, 45, 54)
tokenBox.TextColor3 = Color3.fromRGB(245, 245, 245)
tokenBox.PlaceholderText = "Paste local bridge token"
tokenBox.ClearTextOnFocus = false
tokenBox.Font = Enum.Font.Code
tokenBox.TextSize = 12
tokenBox.Text = tostring(plugin:GetSetting(SETTINGS_KEY) or "")
tokenBox.LayoutOrder = 2
tokenBox.Parent = root

local status = label("Not connected. Start the companion with: lumquo_desktop_bridge.py serve", 38, 3)
local listTitle = label("Reviewed Lumquo scripts", 24, 5)

local scriptList = Instance.new("ScrollingFrame")
scriptList.Name = "ScriptList"
scriptList.Size = UDim2.new(1, 0, 1, -428)
scriptList.BackgroundColor3 = Color3.fromRGB(35, 38, 46)
scriptList.BorderSizePixel = 0
scriptList.ScrollBarThickness = 6
scriptList.CanvasSize = UDim2.new()
scriptList.AutomaticCanvasSize = Enum.AutomaticSize.Y
scriptList.LayoutOrder = 6
scriptList.Parent = root

local listPadding = Instance.new("UIPadding")
listPadding.PaddingTop = UDim.new(0, 8)
listPadding.PaddingBottom = UDim.new(0, 8)
listPadding.PaddingLeft = UDim.new(0, 8)
listPadding.PaddingRight = UDim.new(0, 8)
listPadding.Parent = scriptList

local listLayout = Instance.new("UIListLayout")
listLayout.Padding = UDim.new(0, 8)
listLayout.Parent = scriptList

local function request(path: string, method: string, body: any?): any
	local token = tokenBox.Text
	if #token < 40 then
		error("Paste the local bridge token first.")
	end
	plugin:SetSetting(SETTINGS_KEY, token)
	local options = {
		Url = BASE_URL .. path,
		Method = method,
		Headers = {
			["X-Lumquo-Local-Token"] = token,
			["Accept"] = "application/json",
		},
	}
	if body ~= nil then
		options.Headers["Content-Type"] = "application/json"
		options.Body = HttpService:JSONEncode(body)
	end
	local response = HttpService:RequestAsync(options)
	if not response.Success then
		error("Local bridge returned HTTP " .. tostring(response.StatusCode))
	end
	return HttpService:JSONDecode(response.Body)
end

local function resolveTarget(name: string): Instance
	if not ALLOWED_SERVICES[name] then
		error("Unsupported destination service.")
	end
	if name == "StarterPlayerScripts" then
		return StarterPlayer:WaitForChild("StarterPlayerScripts")
	end
	return game:GetService(name)
end

local function validateScript(item: any)
	if type(item) ~= "table" or type(item.name) ~= "string" or type(item.source) ~= "string" then
		error("Invalid script artifact.")
	end
	if #item.source < 1 or #item.source > MAX_SOURCE_BYTES or string.find(item.source, "%z") then
		error("Script source is empty, too large, or contains a NUL byte.")
	end
	if item.script_class ~= "Script" and item.script_class ~= "LocalScript" and item.script_class ~= "ModuleScript" then
		error("Unsupported script class.")
	end
	if not ALLOWED_SERVICES[item.target_service] then
		error("Unsupported destination service.")
	end
	local compatible = (item.script_class == "Script" and (item.target_service == "ServerScriptService" or item.target_service == "ServerStorage"))
		or (item.script_class == "LocalScript" and item.target_service == "StarterPlayerScripts")
		or (item.script_class == "ModuleScript" and (item.target_service == "ReplicatedStorage" or item.target_service == "ServerStorage"))
	if not compatible then
		error("Script class and destination are incompatible.")
	end
	if item.source_path ~= nil then
		if type(item.source_path) ~= "string" then
			error("Invalid project source path.")
		end
		if #item.source_path > 240 or string.find(item.source_path, "\\", 1, true)
			or string.find(item.source_path, "//", 1, true) then
			error("Project source path is too long or contains an unsafe separator.")
		end
		local root, relative = string.match(item.source_path, "^src/([^/]+)/(.+)$")
		if not root or (root ~= "server" and root ~= "client" and root ~= "shared")
			or not relative or not string.match(relative, "%.lua$") then
			error("Unsupported project source path.")
		end
		local expectedService = root == "server" and "ServerScriptService"
			or root == "client" and "StarterPlayerScripts"
			or root == "shared" and "ReplicatedStorage"
		local expectedClass = root == "server" and "Script"
			or root == "client" and "LocalScript"
			or root == "shared" and "ModuleScript"
		if expectedService ~= item.target_service or expectedClass ~= item.script_class then
			error("Project source path does not match its destination.")
		end
		local segments = string.split(relative, "/")
		for index, segment in segments do
			if segment == "" or segment == "." or segment == ".."
				or #segment > 80 or not string.match(segment, "^[A-Za-z0-9 _.-]+$") then
				error("Project source path contains an unsafe segment.")
			end
			if index == #segments and not string.match(segment, "^[A-Za-z0-9 _.-]+%.lua$") then
				error("Project source filename is invalid.")
			end
		end
	end
end

local function sanitizeLogMessage(message: string): string
  local cleaned = string.gsub(message, "%c", " ")
  cleaned = string.gsub(cleaned, "[Bb]earer%s+[%w_%-%.]+", "Bearer [REDACTED]")
  cleaned = string.gsub(cleaned, "([Tt][Oo][Kk][Ee][Nn]%s*[:=]%s*)[^%s,;]+", "%1[REDACTED]")
  cleaned = string.gsub(cleaned, "([Ss][Ee][Cc][Rr][Ee][Tt]%s*[:=]%s*)[^%s,;]+", "%1[REDACTED]")
  cleaned = string.gsub(cleaned, "sk%-[%w_%-]+", "[REDACTED_API_KEY]")
  cleaned = string.gsub(cleaned, "gh[pousr]_[%w]+", "[REDACTED_GITHUB_TOKEN]")
  cleaned = string.gsub(cleaned, "github_pat_[%w_]+", "[REDACTED_GITHUB_TOKEN]")
  cleaned = string.gsub(cleaned, "sb_secret_[%w_%-]+", "[REDACTED_SUPABASE_KEY]")
  cleaned = string.gsub(cleaned, "eyJ[%w_%-]+%.[%w_%-]+%.[%w_%-]+", "[REDACTED_JWT]")
  if #cleaned > MAX_LOG_MESSAGE then cleaned = string.sub(cleaned, 1, MAX_LOG_MESSAGE) .. "…" end
  return cleaned
end
local function stopErrorCapture()
  if captureConnection then captureConnection:Disconnect(); captureConnection = nil end
end
local function startErrorCapture()
  stopErrorCapture(); capturedLogs = {}; capturedBytes = 0
  captureConnection = LogService.MessageOut:Connect(function(message, messageType)
    local level = messageType == Enum.MessageType.MessageError and "error" or messageType == Enum.MessageType.MessageWarning and "warning" or nil
    if not level then return end
    if #capturedLogs >= MAX_LOG_ENTRIES then
      stopErrorCapture(); status.Text = "Capture limit reached (80 entries). Stop and upload or clear the captured log."
      return
    end
    local cleaned = sanitizeLogMessage(tostring(message))
    local size = #cleaned + #level + 32
    if capturedBytes + size > MAX_LOG_BYTES then
      stopErrorCapture(); status.Text = "Capture size limit reached (24 KB). Stop and upload or clear the captured log."
      return
    end
    table.insert(capturedLogs, { level = level, message = cleaned }); capturedBytes += size
  end)
  status.Text = "Capturing new Studio errors and warnings only. Stop capture before upload."
end
local function clearScriptList()
	for _, child in scriptList:GetChildren() do
		if child:IsA("GuiObject") then
			child:Destroy()
		end
	end
end

local function importDisabled(item: any)
	validateScript(item)
	local target = resolveTarget(item.target_service)
	local parent = target
	local scriptName = item.name
	if item.source_path then
		local _, relative = string.match(item.source_path, "^src/([^/]+)/(.+)$")
		local segments = string.split(relative, "/")
		scriptName = string.gsub(segments[#segments], "%.lua$", "")
		scriptName = string.gsub(scriptName, "%.server$", "")
		scriptName = string.gsub(scriptName, "%.client$", "")
		for index = 1, #segments - 1 do
			local folderName = segments[index]
			local folder = parent:FindFirstChild(folderName)
			if not folder then
				folder = Instance.new("Folder")
				folder.Name = folderName
				folder.Parent = parent
			end
			if not folder:IsA("Folder") then
				error("A non-folder already occupies " .. folderName .. ".")
			end
			parent = folder
		end
	else
		local folder = target:FindFirstChild("Lumquo Review")
		if not folder then
			folder = Instance.new("Folder")
			folder.Name = "Lumquo Review"
			folder.Parent = target
		end
		parent = folder
	end
	if parent:FindFirstChild(scriptName) then
		error(scriptName .. " already exists at the destination. Existing content was not replaced.")
	end
	local imported = Instance.new(item.script_class)
	imported.Name = scriptName
	imported.Source = item.source
	if imported:IsA("Script") or imported:IsA("LocalScript") then
		imported.Disabled = true
	end
	imported.Parent = parent
	status.Text = "Imported " .. item.name .. " as a disabled review copy. Inspect it before enabling."
end

local function refreshScripts()
	status.Text = "Loading reviewed scripts…"
	clearScriptList()
	local response = request("/v1/roblox/scripts", "GET", nil)
	if type(response.scripts) ~= "table" then
		error("Unexpected script list response.")
	end
	for index, item in response.scripts do
		validateScript(item)
		local row = Instance.new("Frame")
		row.Size = UDim2.new(1, -4, 0, 68)
		row.BackgroundColor3 = Color3.fromRGB(47, 51, 61)
		row.BorderSizePixel = 0
		row.LayoutOrder = index
		row.Parent = scriptList

		local name = Instance.new("TextLabel")
		name.Size = UDim2.new(1, -110, 0, 24)
		name.Position = UDim2.fromOffset(8, 4)
		name.BackgroundTransparency = 1
		name.TextColor3 = Color3.fromRGB(245, 245, 245)
		name.TextXAlignment = Enum.TextXAlignment.Left
		name.Font = Enum.Font.GothamSemibold
		name.TextSize = 12
		name.Text = item.name .. " · v" .. tostring(item.version)
		name.Parent = row

		local detail = Instance.new("TextLabel")
		detail.Size = UDim2.new(1, -110, 0, 28)
		detail.Position = UDim2.fromOffset(8, 30)
		detail.BackgroundTransparency = 1
		detail.TextColor3 = Color3.fromRGB(180, 188, 202)
		detail.TextXAlignment = Enum.TextXAlignment.Left
		detail.Font = Enum.Font.Gotham
		detail.TextSize = 10
		detail.Text = item.script_class .. " → " .. item.target_service
		detail.Parent = row

		local importButton = Instance.new("TextButton")
		importButton.Size = UDim2.fromOffset(92, 32)
		importButton.Position = UDim2.new(1, -100, 0.5, -16)
		importButton.BackgroundColor3 = Color3.fromRGB(52, 94, 160)
		importButton.TextColor3 = Color3.new(1, 1, 1)
		importButton.Font = Enum.Font.GothamSemibold
		importButton.TextSize = 10
		importButton.Text = "Import disabled"
		importButton.Parent = row
		importButton.Activated:Connect(function()
			local ok, err = pcall(importDisabled, item)
			if not ok then
				status.Text = tostring(err)
			end
		end)
	end
	status.Text = "Loaded " .. tostring(#response.scripts) .. " reviewed script(s). Imports stay disabled."
end

local refreshButton = button("Refresh scripts from Lumquo", 4, function()
	local ok, err = pcall(refreshScripts)
	if not ok then status.Text = tostring(err) end
end)

local uploadButton = button("Upload selected script to Lumquo", 7, function()
	local selected = Selection:Get()
	if #selected ~= 1 then
		status.Text = "Select exactly one Script, LocalScript or ModuleScript."
		return
	end
	local object = selected[1]
	if not object:IsA("LuaSourceContainer") then
		status.Text = "The selected object is not a script."
		return
	end
	local targetName: string? = nil
	local current: Instance? = object.Parent
	while current and current ~= game do
		if ALLOWED_SERVICES[current.Name] then
			targetName = current.Name
			break
		end
		current = current.Parent
	end
	if not targetName then
		status.Text = "Place the script under a supported service before uploading."
		return
	end
	local body = {
		name = object.Name,
		script_class = object.ClassName,
		target_service = targetName,
		source = object.Source,
	}
	local ok, err = pcall(function()
		validateScript(body)
		request("/v1/roblox/scripts", "POST", body)
	end)
	if ok then
		status.Text = "Uploaded " .. object.Name .. " as a new project artifact. It was not executed."
	else
		status.Text = tostring(err)
	end
end)

local captureButton = button("Start error capture", 9, function()
  if captureConnection then
    stopErrorCapture()
    status.Text = "Capture stopped. " .. tostring(#capturedLogs) .. " entries ready for review."
  else
    local ok, err = pcall(startErrorCapture); if not ok then status.Text = tostring(err) end
  end
end)
local uploadLogsButton = button("Upload captured playtest log", 10, function()
  stopErrorCapture()
  if #capturedLogs == 0 then status.Text = "No captured errors or warnings to upload."; return end
  local ok, result = pcall(function()
    return request("/v1/roblox/playtest-logs", "POST", { name = "Roblox Playtest Log " .. os.date("!%Y-%m-%d %H-%M-%S"), entries = capturedLogs })
  end)
  if ok then status.Text = "Uploaded " .. tostring(#capturedLogs) .. " redacted log entries."; capturedLogs = {}; capturedBytes = 0
  else status.Text = tostring(result) end
end)
local clearLogsButton = button("Clear captured playtest log", 11, function()
  stopErrorCapture(); capturedLogs = {}; capturedBytes = 0
  status.Text = "Captured playtest log cleared locally."
end)

label("Safety: imports are placed in a 'Lumquo Review' folder. Script and LocalScript copies remain Disabled. Nothing is run or published. Log capture is opt-in and records only new errors/warnings until stopped.", 66, 8)

toggleButton.Click:Connect(function()
	widget.Enabled = not widget.Enabled
end)

widget:BindToClose(function()
  stopErrorCapture()
  widget.Enabled = false
end)
