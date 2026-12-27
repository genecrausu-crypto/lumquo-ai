# Lumquo Desktop Bridge Companion

This initial companion synchronizes validated Blender scene-plan JSON only. It does not execute code, control Blender remotely, or transfer arbitrary project files.

## Requirements

- Python 3.10+
- A Lumquo project with a paired desktop device and the scene:read and/or scene:write permission.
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

## Current limitations

This is an initial folder-sync transport. The Blender add-on still imports a selected JSON file and exports selected Lumquo primitives to a JSON file. For now, move files through the sync folders and use those add-on controls; automatic in-Blender import/export and background operation are not yet connected. No .blend, FBX, GLB, custom mesh, UV, rig, animation or Roblox Studio transfer is implemented.

Only use it with projects and Blender files you own or are authorized to edit. It does not publish projects or invoke paid services.
