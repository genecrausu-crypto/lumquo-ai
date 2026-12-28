# Lumquo Desktop Bridge Companion

This companion transfers validated Blender scene-plan JSON and reviewed Roblox Luau source artifacts through a permission-scoped cloud device. It does not execute code, control either application autonomously, or publish projects.

## Requirements

- Python 3.10+
- A Lumquo project with a paired desktop device. Grant scene:read/scene:write for Blender and artifact:read/artifact:write for Roblox Studio.
- OS credential-store support via the Python package keyring.

Install: python -m pip install keyring

On Windows, keyring uses Windows Credential Locker when available. Do not replace it with a plaintext credential file.

## Pair once

In Lumquo, create and approve a desktop device for the intended project. Copy the one-time credential from the approval response. Run:

    python lumquo_desktop_bridge.py --url https://YOUR-LUMQUO-DOMAIN pair

Paste the credential at the hidden prompt. It is stored using the OS credential store, not in the sync folder or command history. If lost, revoke the device in Lumquo and pair a new one.

## Sync

    python lumquo_desktop_bridge.py --url https://YOUR-LUMQUO-DOMAIN sync --watch

Default folder: ~/LumquoBridge

- inbox/: scene plans downloaded from the paired project.
- outbox/: place exported Blender scene-plan JSON files here to upload.
- sent/: successfully uploaded files are moved here; existing files are never overwritten.

Ctrl+C stops syncing. Polling defaults to 15 seconds and cannot be configured below 5 seconds. The server re-checks credential expiry, revocation, project state and scopes on every request. Signed download URLs expire quickly and are fetched immediately.

## Local Game Mod Manager and live Blender bridge

Install the single Python dependency required for a protected local token store:

    python -m pip install keyring

For local 7 Days to Die mod management, no cloud device pairing is required. Start the companion with the exact Lumquo preview or site origin you are currently using:

    python lumquo_desktop_bridge.py --url https://YOUR-LUMQUO-DOMAIN serve

The companion binds only to 127.0.0.1:8765, generates a separate random local token, and prints it once. Paste that token into **Integrations → Game Mod Manager**. ZIP mod inspection, installation and uninstall remain local to your PC. Keep the companion process running while using the panel.

For Blender and Roblox cloud-backed operations, first pair a desktop device in Lumquo and store its one-time credential with the `pair` command. The same `serve` command detects that stored credential and enables the paired cloud routes. Without a paired cloud credential, those routes return a clear authorization error, while local Game Mod Manager routes remain available.

## Current limitations

The companion supports folder sync and a localhost-only live scene-plan API for Blender, plus a local Roblox script transfer API used by the Studio plugin. Roblox scripts are limited to 64 KB and a small class/destination allowlist; imports remain disabled for Script and LocalScript instances. No .blend, FBX, GLB, custom mesh, UV, rig, animation, playtest, Output-log repair or publishing workflow is implemented.

Only use it with projects and Blender files you own or are authorized to edit. It does not publish projects or invoke paid services.


## Game Mod Manager — read-only local inventory

The first desktop-side mod-management helper is a separate, read-only command. It does not pair with Lumquo, upload a file list, install mods, or change game files. You explicitly select the game installation folder and run it yourself:

    python mod_manager.py inventory --game-root "C:\\Program Files (x86)\\Steam\\steamapps\\common\\7 Days To Die" --mod-dir Mods

Use the actual installation path on your PC. The default mod folder is `Mods`; `--mod-dir` must remain a relative path inside the selected game folder. The command prints only relative file paths and sizes, not the full game-folder path.

The scanner is read-only and bounded (2,000 files, 10,000 total files/directories, 32 directory levels, 512 MiB per file, 2 GiB total by default). It rejects traversal, absolute paths, symbolic links/reparse points, special files and unsafe folder layouts. It does not read file contents. The inventory output is local terminal output and is not sent to Lumquo.

This is an initial inventory foundation, not a finished installer. Do not grant the cloud app local filesystem access. Installation, backup, rollback and uninstall still require a separately reviewed, explicitly approved desktop workflow.


## Game Mod Manager — ZIP dry-run preview for 7 Days to Die

The desktop-side planner can inspect a user-selected ZIP and preview a safe installation layout. It does not extract the archive or write to the game folder:

    python mod_manager.py plan --game-root "C:\\Program Files (x86)\\Steam\\steamapps\\common\\7 Days To Die" --archive "C:\\Users\\you\\Downloads\\ExampleMod.zip"

The preview recognizes each mod by its \`ModInfo.xml\`, strips only common outer archive folders, maps mod folders directly beneath \`Mods\`, and lists unrelated archive entries that will be excluded. It reports exact relative destination paths, file sizes, existing-file collisions and which replacements require backups. Existing-file replacement previews can be inspected with \`--overwrite-existing\`; this flag does not authorize or perform writes.

This is still a read-only planning command. It never extracts files, creates the Mods folder, overwrites content, makes backups or installs a mod. A separate approved staged-install transaction is the next implementation step. ZIPs with ambiguous layout, unsafe paths, symlinks, encrypted entries, unsupported special files or excessive sizes are rejected.



## User-approved ZIP installation (local desktop command)

The local helper can now install a reviewed 7 Days to Die ZIP after a separate interactive approval:

    python mod_manager.py install --game-root "C:\\Program Files (x86)\\Steam\\steamapps\\common\\7 Days To Die" --archive "C:\\Users\\you\\Downloads\\ExampleMod.zip"

The command prints the dry-run plan first. It installs only files inside detected mod folders, into the game-root \`Mods\` directory. Type exactly \`INSTALL 7 DAYS TO DIE\` to approve. When an existing file would be replaced, rerun with \`--overwrite-existing\`; the original is copied to Lumquo's local application state folder before replacement. Backups and an install manifest are stored outside the game directory. Files are staged in a temporary directory on the same volume, checksummed, and moved into place; if the transaction fails, already-applied files are restored or removed.

This command does not launch the game, change Easy Anti-Cheat settings, modify servers or install arbitrary executables outside the mod folders. It does not yet expose installation through the Lumquo cloud UI or paired desktop bridge, and a separate safe-uninstall workflow remains to be implemented.



## Safe uninstall of a Lumquo-managed mod install

After a successful installation, copy its \`install_id\` from the result and run:

    python mod_manager.py uninstall --game-root "C:\\Program Files (x86)\\Steam\\steamapps\\common\\7 Days To Die" --install-id YOUR_INSTALL_ID

The command previews only the files in that Lumquo install manifest. Type exactly \`UNINSTALL 7 DAYS TO DIE\` to approve. Before changing files, Lumquo verifies every installed file still matches its recorded SHA-256 and every saved original backup still matches its checksum. Changed files, missing backups, unsafe paths and unrecognized manifests block the whole operation. Files created by the install are removed; replaced files are restored from backups. The manifest is retained and marked uninstalled. Empty folders may remain. If a restore fails partway through, Lumquo rolls back the completed uninstall steps and records recovery information if rollback is incomplete.

This removes only files recorded in Lumquo's own install manifest. It never removes unrelated files or guesses which folders belong to a mod.



## Steam game detection for Lumquo's desktop bridge

The desktop bridge now discovers 7 Days to Die only from Steam's registered library metadata (App ID \`251570\`) and its matching \`appmanifest_251570.acf\`. It checks the primary Steam installation and bounded secondary paths from \`steamapps/libraryfolders.vdf\`. It does not recursively search disks or accept an arbitrary path from the cloud app. The bridge returns the detected local game path so you can confirm which copy will be managed.



## Lumquo web UI connection for the 7 Days to Die mod manager

The local bridge exposes these loopback-only routes while \`serve\` is running:

- \`GET /v1/mod-manager/games\` — list Steam-registered 7 Days to Die installations by opaque installation ID.
- \`GET /v1/mod-manager/inventory?installation_id=...\` — list bounded relative Mods-folder metadata.
- \`GET /v1/mod-manager/installs?installation_id=...\` — list active Lumquo-managed install manifests.
- \`POST /v1/mod-manager/plan?installation_id=...&overwrite_existing=false\` — send one ZIP as a bounded raw \`application/zip\` body and receive a dry-run plan.
- \`POST /v1/mod-manager/install?installation_id=...&overwrite_existing=false\` — requires the local approval header \`X-Lumquo-Install-Approval: INSTALL 7 DAYS TO DIE\`.
- \`POST /v1/mod-manager/uninstall\` — JSON body with \`installation_id\` and \`install_id\`; requires \`X-Lumquo-Install-Approval: UNINSTALL 7 DAYS TO DIE\`.

The browser must use the exact HTTPS Lumquo origin used to start the companion. The local server answers CORS preflight only for that origin (plus the existing localhost add-on origins), requires the random local token on every real request, checks the Host header, and binds only to 127.0.0.1. ZIP bytes are streamed to a temporary file on the user's PC, passed to the existing local planner/installer, and deleted afterward; they are not sent to Lumquo's server. Only a Steam-discovered installation ID is accepted—no game-folder path is accepted from the web app. The web UI panel is the next integration step.



## Lumquo Integrations panel

Open **Integrations → Game Mod Manager** to enter the local-only token printed by the companion and connect to Steam-discovered 7 Days to Die installations. The panel loads a bounded Mods-folder inventory and active Lumquo installs, lets you select a ZIP, requests a dry-run plan, displays target files and conflicts, and sends installation/uninstallation requests only after browser confirmation. It does not persist the local token in browser storage. The UI uses only \`http://127.0.0.1:8765\`; no arbitrary URL or game-folder path can be entered.

The first version manages ZIP archives copied into the game's root-level \`Mods\` folder. It does not yet subscribe to Steam Workshop items, change server files, or test multiplayer compatibility. A local Python companion must be running on the same PC. The web panel and automated tests do not replace a real Windows/Steam/7DTD installation test.



The Game Mod Manager API returns only a Steam installation ID and game metadata; absolute Steam library/game folder paths remain inside the local companion and are not sent to the browser.


Modern Chrome requires a secure Lumquo origin and asks for local loopback-network permission before the page can access `127.0.0.1`. Start the connection from the panel's Connect button and allow that request for the Lumquo origin in use. The bridge still applies exact-origin CORS and the local token on every actual request.
