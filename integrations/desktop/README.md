# Lumquo Desktop Companion

The desktop companion provides a permission-scoped local bridge for the Game Mod Manager and selected Blender/Roblox workflows. It runs on the PC where the game or desktop application is installed.

## Requirements

- Windows 10/11 (the local Game Mod Manager workflow is primarily intended for Windows).
- Python 3.10 or newer.
- The Python package `keyring` for storing the random local bridge token in the operating system credential store.
- A local checkout of this Lumquo repository on the same PC that runs Steam and the browser.

On Windows, open PowerShell and check Python:

```powershell
python --version
```

Install the dependency once:

```powershell
python -m pip install keyring
```

On Windows, `keyring` uses the available Windows credential store. Do not replace it with a plaintext token file.

## Get the companion files

If the Lumquo repository is not already on this PC, clone the feature branch once. Run these commands in PowerShell:

```powershell
git clone --branch feature/project-blueprints-orchestrator --single-branch https://github.com/genecrausu-crypto/lumquo-ai.git
cd lumquo-ai
```

Later updates can be pulled from this same repository checkout. Keep the companion on the same feature branch as the Lumquo preview being used.

## Start Game Mod Manager for 7 Days to Die

1. Make sure Steam and the browser are running on the same PC.
2. Open PowerShell in the root of your local Lumquo repository (the folder that contains the `integrations` directory).
3. Open Lumquo, go to **Integrations → Game Mod Manager**, and copy the companion command shown there. It includes the exact HTTPS origin of the Lumquo site currently open.
4. Paste that command into PowerShell and press Enter. It will look like this:

   ```powershell
   python integrations/desktop/lumquo_desktop_bridge.py --url https://YOUR-LUMQUO-DOMAIN serve
   ```

5. The companion binds only to `127.0.0.1:8765`, generates a random local-only token and prints it once. Paste the token into the **Local companion token** field in Lumquo.
6. Click **Connect and find my Steam games**. When Chrome asks to allow this site to access the local network/loopback service, choose **Allow**.
7. Keep the PowerShell window open while using the Game Mod Manager. Press **Ctrl+C** in that window to stop the companion.

The companion must use the exact HTTPS origin displayed in the current Lumquo browser tab. When switching to a different preview deployment or site hostname, stop the old companion and start it again with the newly copied command. The token is temporary; restarting the service creates a new token, which must be pasted into the page again.

The local mod-management routes do not need a paired cloud device, external API key, paid service or administrator privileges. The browser and companion must be on the same PC; the service is not exposed to the LAN.

### What the Game Mod Manager currently does

For **7 Days to Die only**, the companion can:

- Discover Steam-registered installations using Steam's library metadata and App ID `251570`.
- Read bounded file inventory and selected `ModInfo.xml` metadata from the game's `Mods` folder.
- Receive a ZIP selected by the user from the browser and generate a dry-run plan with exact relative destinations, exclusions, conflicts and backup requirements.
- Read bounded `ModInfo.xml` display metadata (name, version and declared dependency names) directly from the ZIP during preview, before the separate install approval.
- Install the reviewed mod files only after a separate explicit confirmation. Existing files are backed up outside the game folder, install records contain checksums, and failed transactions attempt rollback.
- List Lumquo-managed installs and uninstall only files recorded in the selected Lumquo manifest, restoring verified backups where applicable.
- Compare client and server manifests that the user pastes into the UI. This is an offline comparison only; it does not connect to or inspect a live multiplayer server.

ZIP bytes travel from the browser directly to the local loopback companion. They are not uploaded to Lumquo's cloud API. Absolute Steam/game paths and local inventory remain inside the companion. Archive metadata is untrusted display-only data: it does not validate dependency versions, game-version support, loading order or multiplayer compatibility.

### Game Mod Manager boundaries

- The cloud website cannot access Steam or the local filesystem without this companion.
- The current verified game adapter is 7 Days to Die. Other games shown in type definitions are not thereby supported.
- There is no automatic Steam Workshop subscription, automatic catalogue download, Nexus API integration, game launch, server-side installation, remote server inspection, or runtime compatibility test.
- Mod sources remain user-selected. Review the source, version, dependencies, game version, multiplayer requirements and licence before installing.
- Automated CI tests do not replace testing on a real Windows PC with Steam and a real 7 Days to Die installation. Local install availability remains subject to that real-device verification.

### Troubleshooting

- **Python is not recognized:** install Python 3.10+ and enable its PATH/launcher option, then reopen PowerShell. On systems with the Python launcher, `py --version` and `py -m pip install keyring` can be used; use the matching `py` command to start the script.
- **The keyring module is missing:** run `python -m pip install keyring` using the same Python installation that runs the companion.
- **Lumquo cannot connect:** confirm the companion process is still running, the token was copied from that process, and the companion was started with the exact current Lumquo origin. Allow the browser's local-network permission.
- **Port 8765 is already in use:** close an older companion process before starting another instance. The current web panel expects this port.
- **The token is lost:** stop and restart the companion, then paste the newly printed token. Do not share the token with anyone.

## Optional Blender and Roblox cloud workflows

These workflows use the same local `serve` command, but additionally require a separately paired desktop device in Lumquo.

### Pair once

In Lumquo, create and approve a desktop device for the intended project. Grant only the scopes required by the workflow (for example, scene read/write for Blender or artifact read/write for Roblox). Run from the repository root:

```powershell
python integrations/desktop/lumquo_desktop_bridge.py --url https://YOUR-LUMQUO-DOMAIN pair
```

Paste the one-time pairing credential at the hidden prompt. It is stored using the OS credential store, not in the sync folder or command history. If lost, revoke the device in Lumquo and pair a new one.

For the local Blender/Roblox routes, start the companion using the **same `serve` command described above**. If a valid paired cloud credential is stored, the paired routes are enabled. Without it, Game Mod Manager's local routes remain available.

### Folder sync

```powershell
python integrations/desktop/lumquo_desktop_bridge.py --url https://YOUR-LUMQUO-DOMAIN sync --watch
```

Default folder: `~/LumquoBridge`

- `inbox/`: scene plans downloaded from the paired project.
- `outbox/`: place exported Blender scene-plan JSON files here to upload.
- `sent/`: successfully uploaded files are moved here; existing files are never overwritten.

Ctrl+C stops syncing. Polling defaults to 15 seconds and cannot be configured below 5 seconds. The server re-checks credential expiry, revocation, project state and scopes on every request.

## Current desktop integration limitations

The companion transfers validated Blender scene-plan JSON and reviewed Roblox Luau source artifacts. It does not execute arbitrary code, control either application autonomously, or publish projects. Roblox scripts are limited to 64 KB and a small class/destination allowlist; imports remain disabled for Script and LocalScript instances. No .blend, FBX, GLB, custom mesh, UV, rig, animation, playtest, Output-log repair or publishing workflow is implemented.

Only use it with projects and game files you own or are authorized to edit. It does not publish projects or invoke paid services.

If a Game Mod Manager install or uninstall reports that rollback was incomplete, reconnect or refresh the panel. It will show a **Recovery required** warning when a valid local recovery record is present. Preserve the local install-state and backups folders; the companion currently reports recovery metadata only and does not automate recovery. Do not retry that install/uninstall until the changed files and backups have been reviewed manually.
