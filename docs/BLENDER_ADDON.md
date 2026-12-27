# Lumquo Blender Scene Builder prototype

This is an installable Blender add-on for a **manual, reviewed handoff**. It is not a live cloud connector and does not pair Blender with a Lumquo account. The user imports a JSON plan and explicitly presses **Validate & Build Scene**.

The add-on creates simple mesh blockouts and materials from a small allowlist. It does not execute Python supplied by Lumquo, run shell commands, or make network requests.

## Install

1. Download integrations/blender/lumquo_scene_builder.py from this branch.
2. In Blender, open Edit → Preferences → Add-ons → Install from Disk and select the .py file.
3. Enable Lumquo Scene Builder.
4. In the 3D View, open the right sidebar with N and select the Lumquo tab.
5. Choose a JSON scene plan and press Validate & Build Scene.
6. Inspect the new collection. Save the .blend file yourself when satisfied.

## Scene plan format (schema version 1)

Example:

    {
      "schema_version": 1,
      "name": "Roblox Obby Blockout",
      "objects": [
        {
          "name": "Start Platform",
          "primitive": "CUBE",
          "location": [0, 0, 0],
          "rotation_degrees": [0, 0, 0],
          "scale": [5, 0.5, 5],
          "material": {"name": "Bright Blue", "base_color": "#2388FF", "metallic": 0.0, "roughness": 0.65}
        },
        {
          "name": "Jump Sphere",
          "primitive": "UV_SPHERE",
          "location": [0, 3, 0],
          "scale": [1, 1, 1],
          "material": {"name": "Golden", "base_color": "#FFC928", "metallic": 0.1, "roughness": 0.35}
        }
      ]
    }

Allowed primitives: CUBE, UV_SPHERE, ICO_SPHERE, CYLINDER, CONE, PLANE.

Limits: 100 objects, 256 KB input, unique safe names, finite bounded transforms, positive scale and optional hex-color material. Unsupported fields are rejected before scene changes. The operator is undoable and attempts rollback if object creation fails.

## Current capability

Lumquo can prepare a structured scene plan, and this add-on can turn it into actual Blender mesh primitives and materials after you import and approve it. This is a first creation path for blockouts and simple prototypes.

## Not implemented yet

- Live Lumquo ↔ Blender connection, account pairing and project-scoped authorization.
- Automatic transfer of plans and return of .blend/.fbx/.glb artifacts.
- Custom topology, modifiers, UV unwrapping, rigging, animation and high-quality asset generation.
- Automated Blender rendering/validation and Roblox Studio import.
- Authenticated transport, request signing, audit logs and pause/stop control.

Do not describe Blender as fully integrated until an authenticated bridge and end-to-end artifact round trip are implemented and tested. This prototype is a local manual handoff only.
