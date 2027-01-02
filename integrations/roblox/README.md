# Lumquo Roblox Studio bridge

This is the first permission-scoped Studio connector. It transfers reviewed Luau source artifacts through the paired Python desktop companion; it does not remotely execute code, run playtests, or publish a Roblox experience.

## What it supports

- Pair the desktop companion to one active Lumquo project using the owner-approved desktop device credential.
- Grant only the artifact:read and/or artifact:write scopes required for Roblox source transfer.
- Studio plugin retrieves versioned Luau artifacts from the paired project through the companion's loopback-only API.
- Current accepted Luau files from a Lumquo Roblox scaffold preserve their Rojo service/folder mapping (shared → ReplicatedStorage/Shared, server → ServerScriptService, client → StarterPlayerScripts). Uploaded standalone artifacts are placed in a Lumquo Review folder under their declared service.
- Imported Script and LocalScript instances are always created with Disabled = true. ModuleScript instances are inert until another script explicitly requires them.
- Upload exactly one selected Script, LocalScript, or ModuleScript at a time as a new immutable project artifact.
- Optionally capture new Studio errors and warnings, stop capture, then explicitly upload the bounded/redacted log as a private versioned project artifact. Capture has a clear action and stops automatically if its entry or byte cap is reached.
- To collect a playtest log, start capture, manually start/stop Play or Test in Studio, stop capture, inspect the count/status, then choose whether to upload. Lumquo does not start the playtest.

Supported destinations and class restrictions:

| Class | Allowed destination |
| --- | --- |
| Script | ServerScriptService, ServerStorage |
| LocalScript | StarterPlayerScripts |
| ModuleScript | ReplicatedStorage, ServerStorage |

Source is limited to 64 KB per script. No arbitrary filesystem paths, shell commands, remote URLs, script execution, or publishing are exposed.

## Setup

1. Install the Python companion dependencies as documented in ../desktop/README.md.
2. Pair the companion using the one-time credential from Lumquo's desktop device pairing panel. Select the Roblox artifact permissions; do not grant Blender scene permissions unless you also use Blender.
3. Start the companion with: python lumquo_desktop_bridge.py --url https://YOUR-LUMQUO-HOST serve
4. In Roblox Studio, enable HTTP Requests for the place while testing the plugin. Install LumquoStudioPlugin.lua as a local Studio plugin (Plugins > Plugins Folder, then place the file in the local plugins folder and restart Studio).
5. Open Plugins > Lumquo > Lumquo Studio Bridge and paste the local token printed by the companion. The token is stored in Studio's plugin settings and is separate from the cloud credential.
6. Click Refresh scripts from Lumquo. Inspect the displayed script names, classes and destinations. Click Import disabled only for scripts you want copied into the place.
7. Review imported source in Studio before manually enabling or referencing anything. Uploading a selected script requires selecting exactly one supported script and clicking Upload selected script to Lumquo.

## Security model and limitations

- The cloud device credential remains in the operating system credential manager; it is never placed in the Studio plugin.
- The Studio plugin talks only to http://127.0.0.1:8765; the companion validates the local token, Host header, request size, script class, destination and source.
- Cloud requests are HTTPS, project-scoped, scope-checked on every request, checksummed and audited.
- A local token is required for every plugin request. Keep the companion process running only while Studio needs it; stopping the process invalidates the current local token.
- The plugin does not automatically execute imported scripts. The user must inspect and manually enable approved Script/LocalScript code. Playtesting is manually started by the developer in Studio; the plugin only observes new Output error/warning messages while capture is active.
- This is not yet a full Roblox Studio automation loop. It does not create full place hierarchies, import Blender meshes, initiate playtests, repair projects autonomously, or publish. Output capture is opt-in and limited to new errors/warnings during the capture session.
- Roblox Studio runtime compatibility and end-to-end transfer still require a real Studio test on a paired non-production project. CI currently checks the Python companion contract and source-level plugin safety markers, not Studio's runtime.
