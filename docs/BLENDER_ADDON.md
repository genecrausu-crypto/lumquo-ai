# Lumquo Blender Scene Builder prototype

This is an installable Blender add-on for a **reviewed scene-plan handoff**. With the Lumquo Desktop Bridge companion running, it can pull and push validated scene-plan JSON over a token-authenticated localhost connection.

## Install

1. Download `integrations/blender/lumquo_scene_builder.py` from this branch.
2. In Blender, open Edit → Preferences → Add-ons → Install from Disk and select the .py file.
3. Enable Lumquo Scene Builder.
4. In the 3D View, open the right sidebar with N and select the Lumquo tab.

## Import a Lumquo plan

1. Choose a JSON scene plan in the Lumquo sidebar.
2. Press **Validate & Build Scene**.
3. Inspect the generated collection and save the .blend file yourself.

## Return selected objects to Lumquo

1. Select only objects created by Lumquo Scene Builder. Other Blender objects are deliberately rejected.
2. Choose an output path ending in `.json` under **Export plan**.
3. Press **Export Selected to Lumquo**.
4. Upload the resulting JSON into the matching Lumquo project as a project artifact. The JSON is a structured scene plan, not a .blend file or a custom mesh export.

The export preserves the allowlisted primitive type, object names, world transforms (including parent transforms), and first material's base color, metallic and roughness values. Mirrored or zero world scales are rejected. Export is bounded to 100 objects and 256 KB, validated against schema version 1, and uses exclusive file creation so it cannot overwrite an existing file. It does not execute scripts or shell commands. Live scene-plan transfers use only the localhost companion API.

## Live connection\n\n1. Pair the desktop companion from Lumquo Integrations and store the one-time device credential with the companion's `pair` command.\n2. Start the companion with its `serve` command. It listens only on `127.0.0.1:8765` and prints a separate random local token.\n3. In Blender, open Edit → Preferences → Add-ons → Lumquo Scene Builder and paste the local token into the password field.\n4. In the Lumquo sidebar, use **Pull Scene Plans from Lumquo** to import reviewed plans into new collections, or **Send Selected to Lumquo** to upload selected Lumquo-created primitives. Both actions show a confirmation dialog.\n5. Keep the companion process running while using live actions. Stop it with Ctrl+C when finished; restart it to rotate the local token.\n\nThe local broker does not bind to a LAN interface, has no arbitrary command or filesystem API, checks a random token on each request, and only accepts the bounded scene-plan schema. The cloud device credential remains in the OS credential store and is never placed in Blender preferences. The separate local token is stored in Blender's user add-on preferences.\n\n## Scene plan format

Schema version 1 contains a scene name and an array of objects. Allowed primitives: CUBE, UV_SPHERE, ICO_SPHERE, CYLINDER, CONE, PLANE. Each object supports location, rotation in degrees, scale and an optional hex-color material.

Limits: 100 objects, 256 KB, unique safe names, finite bounded transforms, positive scale and optional material values between 0 and 1. Unsupported fields are rejected before scene changes. The import operator is undoable and rolls back partially created objects if construction fails.

## Current capability and boundaries

Lumquo can prepare structured scene plans; the add-on can build simple Blender mesh blockouts, pull plans from the paired project, and push selected Lumquo primitives back as validated JSON artifacts. This is a live two-way scene-plan connection, not a general-purpose Blender automation interface.

Not implemented: custom topology, modifiers, UVs, rigging, animation, rendering, .blend/.fbx/.glb transfer, Roblox Studio import, automatic background sync, or end-to-end tests against a deployed non-production environment. Do not describe Blender as fully integrated until an authenticated bridge and real Blender runtime tests exist.
