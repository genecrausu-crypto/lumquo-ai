# Lumquo Blender Scene Builder prototype

This is an installable Blender add-on for a **manual, reviewed handoff**. It is not a live cloud connector and does not pair Blender with a Lumquo account.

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

The export preserves the allowlisted primitive type, object names, world transforms (including parent transforms), and first material's base color, metallic and roughness values. Mirrored or zero world scales are rejected. Export is bounded to 100 objects and 256 KB, validated against schema version 1, and uses exclusive file creation so it cannot overwrite an existing file. It does not execute scripts or contact a network service.

## Scene plan format

Schema version 1 contains a scene name and an array of objects. Allowed primitives: CUBE, UV_SPHERE, ICO_SPHERE, CYLINDER, CONE, PLANE. Each object supports location, rotation in degrees, scale and an optional hex-color material.

Limits: 100 objects, 256 KB, unique safe names, finite bounded transforms, positive scale and optional material values between 0 and 1. Unsupported fields are rejected before scene changes. The import operator is undoable and rolls back partially created objects if construction fails.

## Current capability and boundaries

Lumquo can prepare a structured scene plan; the add-on can build simple Blender mesh blockouts and export selected Lumquo primitives back to a validated JSON plan. This provides a **manual two-way scene-plan handoff**, not a live synchronized connection.

Not implemented: account pairing, authenticated transport, automatic transfer, custom topology, modifiers, UVs, rigging, animation, rendering, .blend/.fbx/.glb transfer, Roblox Studio import, or end-to-end connector tests. Do not describe Blender as fully integrated until an authenticated bridge and real Blender runtime tests exist.
