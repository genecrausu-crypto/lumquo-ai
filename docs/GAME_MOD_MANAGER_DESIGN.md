# Lumquo Game Mod Manager

## Goal

Provide a permission-scoped, free-first mod management workflow for games the user owns. The first supported game target is 7 Days to Die, with the architecture designed to add other games only after their installation layouts and compatibility rules are verified.

This is a product design and implementation contract. It does not claim that local Steam access, game launch, or runtime verification is already connected.

## User workflows

1. **Discover and inspect** — search trusted public mod catalogues where permitted, or import a mod archive/folder chosen by the user. Display source, version, supported game versions, dependencies, install instructions and multiplayer notes when known. Unknown metadata stays explicitly unknown.
2. **Detect game** — the desktop companion enumerates only user-approved Steam/library folders and identifies a game using verified manifests and user confirmation. It never scans the whole device.
3. **Plan install** — inspect archive contents and propose exact destination paths. Show conflicts, dependencies, game-version mismatches and whether a mod is client-side, server-side, or both. No files change during planning.
4. **Approve and install** — require an explicit per-install confirmation. Stage files in a temporary directory, validate paths and file types, create a restore point/backup for every overwritten file, then atomically move the validated files into the selected game mod directory.
5. **Diagnose** — compare installed files with the selected mod manifest and report missing files, nested-folder mistakes, unresolved dependencies, duplicate/conflicting files and known game-version incompatibilities. Never silently modify files to "fix" a problem.
6. **Undo and update** — retain an install manifest and backups so a user can uninstall only files Lumquo installed, restore overwritten files, or review an update diff before applying it.
7. **Multiplayer profile** — distinguish local client mods from server-required mods and warn that every player/server may need matching versions. Do not connect to, modify, or administer a remote server without separate explicit authorization.

## Trust and permission model

- The cloud Lumquo app cannot read or modify local Steam folders by itself. A separate signed desktop companion is required for local file operations.
- Pairing is opt-in. The user selects individual Steam library/game folders; the companion grants least-privilege read access first and asks separately for write access.
- Every install, update, uninstall, restore, game launch, and remote-server operation is a distinct user-approved action. No persistent blanket write permission.
- The companion exposes a narrow allowlisted file-operation API, not a general shell, terminal, arbitrary process execution, or unrestricted filesystem browser.
- Reject absolute paths, traversal, drive/UNC paths, alternate data streams, symlinks/reparse points, device files, path collisions and archive bombs. Enforce file-count, expanded-size and nesting limits.
- Stage and validate archives before touching the game directory. Verify checksums where supplied; do not claim a mod is authentic when no trusted checksum/signature exists.
- Keep an append-only local audit record of approved actions, file hashes, destination paths and rollback status. Do not upload mod contents or unrelated local files by default.
- Never request administrator privileges unless a separately reviewed, unavoidable use case is identified. Initial scope should operate within user-writable game folders.
- Mod discovery must respect each catalogue's terms, access limits and licensing. If automated download is not permitted, provide a source link and user-selected manual import.
- Free public endpoints are rate-limited and may change. Paid catalogues, paid APIs and paid AI providers stay disabled; no surprise charges or automatic paid fallback.

## Compatibility and multiplayer rules

Each mod record should support:
- game identifier and supported game-version range;
- mod version and source URL/provenance;
- required and optional dependencies;
- declared install layout and destination allowlist;
- client/server/both/unknown execution side;
- conflicts and load-order hints when documented;
- checksum/signature metadata when available;
- evidence source and last-checked timestamp.

Compatibility is three-valued: **confirmed**, **warning/unknown**, or **incompatible**. Do not infer confirmed compatibility from a filename or an old community post. A multiplayer checklist should compare client/server mod IDs and versions where the user supplies both manifests; it should not imply that a server was inspected when it was not.

## Phased delivery

### Phase 1 — safe foundation
- Add typed game, mod, dependency, install-plan and install-manifest contracts.
- Add pure archive-path and destination validation, compatibility classification and conflict detection.
- Add tests for traversal, symlinks, archive bombs, duplicate paths, unsupported game versions and client/server distinctions.
- Add a truthful capability entry marking desktop pairing and local installation unavailable until the companion is implemented and verified.

### Phase 2 — 7 Days to Die local companion
- Add explicit pairing and selected-folder permissions.
- Detect the game install and user data locations using verified metadata and user confirmation.
- Implement read-only inventory and dry-run install plans.
- Add staged installation, backups, rollback and safe uninstall with tests.

### Phase 3 — multiplayer and mod catalogues
- [ ] Add trusted catalogue connectors only where terms and APIs allow.
- [ ] Add source provenance, dependency resolution and game-version compatibility.
- [x] Add an offline comparison UI for user-supplied client/server manifests, reporting missing required mods, version mismatches, unknown execution sides and inconsistent side declarations.
- The comparison does not connect to, inspect or modify a live server; it only compares the JSON manifests pasted by the user.

### Phase 4 — broader game support
- Add one game adapter at a time with tests and verified folder layouts.
- Prioritize Minecraft, Skyrim, Fallout and GTA V only after game-specific legal, compatibility and install behavior has been reviewed.

## Acceptance criteria

- No local file access without explicit pairing and selected-folder permission.
- No file changes before the user reviews and approves a dry-run plan.
- Installation is staged, bounded, auditable and reversible.
- Uninstall removes only files recorded in Lumquo's own install manifest and restores prior files where available.
- Multiplayer advice clearly distinguishes client-side, server-side and unknown requirements.
- All core management works without a paid AI provider; optional AI assistance must never be required for safe file operations.
- No claim of working desktop integration until tested on a real non-production game installation.


## Current implementation note

The development branch now includes a standalone desktop-side, read-only inventory scanner for a user-selected game folder. It lists bounded relative file paths and sizes under a selected relative mod directory, without reading file contents or uploading the inventory. It rejects traversal, symlinks/reparse points, special files, excessive file/byte counts, more than 10,000 filesystem entries, and nesting deeper than 32 directory levels. This scanner is not yet wired to Lumquo's cloud UI or the paired device API, and it cannot install, update, back up, restore or uninstall mods. Those operations remain blocked pending a separately reviewed desktop permission and transaction design.


## ZIP dry-run planning update

The desktop helper now inspects user-selected ZIP archives without extraction. For 7 Days to Die, it detects mod folders from a root-level \`ModInfo.xml\`, strips only shared archive wrapper folders while preserving the folder that contains \`ModInfo.xml\`, and maps included files to \`Mods/<ModName>/...\`. Unrelated archive files are shown as excluded. It rejects traversal, unsafe Windows path segments, symlinks, encrypted entries, special file types, case-insensitive duplicate paths, path conflicts, excessive entry counts and expanded sizes. A dry-run preview reports exact destinations and replacement backup requirements. No game files are changed; staged installation and rollback remain outstanding.



## Staged installation transaction update

The local desktop helper now has an interactive ZIP installation command for the 7 Days to Die game-root \`Mods\` folder. It repeats archive and destination validation, stages only detected mod-folder files on the game volume, streams each entry through bounded extraction and checksum verification, then atomically replaces individual destination files. Existing files are backed up to a local application-state directory outside the game folder, and an install manifest records file hashes and backup references. If any later step fails, already-applied files are rolled back; incomplete rollback preserves a recovery record and backups. The CLI requires the exact approval phrase after printing the preview. It does not launch the game or configure EAC. Lumquo cloud UI/desktop pairing and safe uninstall are still outstanding, and no real game installation has been modified or runtime-tested by CI.



## Manifest-scoped uninstall update

The local companion can now uninstall one Lumquo-managed install by its generated install ID. It preflights every manifest path, installed-file hash, backup path and original-file hash before changing any file. Only unchanged regular files beneath the game-root \`Mods\` folder are eligible. Files Lumquo created are removed; files it replaced are restored from their verified external backups. The manifest is retained and marked uninstalled. A failure during restoration rolls back completed steps using snapshots of the installed versions; incomplete rollback leaves an uninstall recovery record. User confirmation is separately required by the CLI. Modified files or tampered/missing backups cause a complete preflight refusal with no game changes.



## Steam install discovery

The desktop companion identifies 7 Days to Die through Steam App ID \`251570\` and the registered \`appmanifest_251570.acf\`, reading at most 20 libraries from the Steam \`libraryfolders.vdf\` file. It validates each resolved game directory and rejects symlinks/reparse points. It does not search arbitrary folders or accept a cloud-supplied destination path. Managed install listings are reconstructed only from valid Lumquo manifests for the detected game root. Steam metadata reads are bounded to 1 MiB for libraryfolders.vdf and 256 KiB for the app manifest. Each file is opened through a no-follow/nonblocking descriptor where supported, checked against its pre-open filesystem identity, and read with a strict max-plus-one-byte bound. Regression tests replace each metadata pathname with a symlink between the metadata check and open and verify the replacement target is not trusted.



## Localhost bridge API for Game Mod Manager

The authenticated desktop companion's local server now provides bounded 7 Days to Die operations on loopback. It discovers installed games from Steam metadata and accepts only a path-derived opaque installation ID. The browser origin must exactly match the HTTPS Lumquo origin configured when starting the companion; preflight allows only GET/POST and a narrow header allowlist. Every actual request also requires the random local token, exact loopback Host, and bounded request size. A request from an untrusted or null Origin is rejected even when it supplies the correct local token. ZIP archives are streamed to a temporary file on the user's PC and passed into the local preview/install functions; no ZIP content or local file paths are uploaded to Lumquo cloud APIs. Install and uninstall use separate exact approval headers. The user-facing panel is integrated into Lumquo's Integrations page; real Windows browser/game verification remains outstanding.



## Game Mod Manager Integrations UI

The authenticated Integrations page contains a Game Mod Manager panel. It talks only to the loopback companion at \`127.0.0.1:8765\`, uses an in-memory local token, lists Steam-discovered 7 Days to Die installations, reads bounded Mods-folder inventory and ModInfo.xml metadata, and lists active Lumquo-managed installs. The user selects a ZIP, receives a dry-run plan with exact file destinations and conflicts, then must separately confirm installation or uninstall in the browser. ZIP bytes go directly to the local bridge; no browser token persistence, arbitrary URL, game path or remote cloud file upload is allowed. Multiplayer mode compares only client/server manifests pasted by the user; no remote server is inspected or modified. Steam Workshop subscriptions, automatic catalogue downloads, game launch and runtime compatibility testing are not implemented. Authenticated real-device testing on Windows with Steam and 7 Days to Die remains outstanding.



## Local-only companion startup

The \`serve\` CLI path now actually starts the loopback server and accepts an optional paired cloud-device credential. With no paired credential, only local Game Mod Manager routes are available; Blender/Roblox cloud-backed routes refuse requests before contacting Lumquo. A paired credential stored through the existing \`pair\` flow re-enables those cloud routes. The local server token is stored in the OS credential store and printed once. This allows 7 Days to Die ZIP mod management without a cloud pairing prerequisite or external API calls.


Browser permission note: Chrome's Local Network Access restrictions require a secure top-level origin and a user permission before a public site can access loopback. The panel initiates the connection only when the user clicks Connect and displays an instruction to allow the request. The desktop bridge continues to enforce standard exact-origin CORS and its local random token.


## Install rollback checksum hardening

Install-failure rollback now verifies each original backup against the checksum recorded when the backup was created, verifies the temporary restore copy, and verifies the restored destination. If backup data is modified during a failed transaction, rollback refuses to overwrite the live file with the altered bytes and retains a recovery-required record and the backup folder for manual recovery. A regression test simulates backup tampering between the first successful file replacement and a later installation failure.


Rollback hardening: recovery rejects symlink, reparse-point and non-regular backup files before reading them, verifies backup and temporary-copy hashes, and verifies the restored destination. If a backup is unsafe or altered, the live installed file is left untouched and a recovery-required record is written.


## Mod source discovery

The Integrations panel provides links to the developer-hosted community forum, Nexus Mods' 7 Days to Die catalogue and 7DaysToDieMods.com. These are discovery links only. Lumquo does not crawl pages, request Nexus API credentials, automate downloads or redistribute mod archives. Nexus documents that API use requires an API key; no key or API integration is configured. Users manually select the archive and inspect the local ZIP preview before installation. Every mod still requires author, game-version, dependency, multiplayer-side and license review; a catalogue listing is not a compatibility guarantee or endorsement.


## Read-only installed mod metadata inspection

The local companion can inspect each root-level `ModInfo.xml` beneath the selected 7 Days to Die Mods folder. It extracts only bounded display metadata (name, display name, author, version, description and declared dependencies), rejects DTD/entity declarations, enforces per-file and per-folder limits, and reports malformed or unsafe metadata as unknown. The UI displays these details as local inventory information only. Metadata is untrusted and does not prove the mod is safe, compatible with the installed game version, or suitable for a multiplayer server. No mod code is imported or executed, and no files are changed.


## Bounded managed-install history

The desktop companion caps managed-install history directory enumeration at 1,000 entries before sorting or loading manifests. This bounds work even when the local state folder contains many invalid or unexpected entries; an oversized folder is reported as unsafe to inspect rather than silently truncating the history. The UI still returns at most 200 valid install summaries. Regression tests cover the accepted 1,000-entry boundary and rejection of the 1,001st entry.


## Manifest read race hardening

Before uninstall trusts a managed-install manifest, the desktop companion checks the file type and size, opens it, verifies that the opened file is the same filesystem object inspected by the metadata check, and reads no more than 1 MiB plus one byte. A path swapped to a different file between the metadata check and open is rejected. This narrows a local time-of-check/time-of-use window and bounds manifest memory use; it does not claim to eliminate every possible filesystem race on every operating system.


The read-only ModInfo.xml inspector also compares the file identity recorded by its initial no-follow metadata check with the opened descriptor. If a local file is replaced between those operations, metadata is reported as unknown rather than reading the replacement as trusted metadata.


## Installer state-folder path validation

Before creating an install record or backup, the desktop companion creates and inspects each component of the state-directory path and refuses symbolic links, reparse points, or non-directory components. The per-game records folder, install folder, and backup folder are checked before any game files are changed. This prevents a pre-existing link in local application state from redirecting new backups outside the intended state directory; filesystem races by another local process are still treated as a platform-hardening concern rather than claimed impossible.


Cleanup after a failed install is also restricted: Lumquo removes only the install folder it successfully created, after revalidating the existing state-directory chain and the install folder itself. A failure during initial state-folder creation cleans up only a verified real directory, never a path reached through a link. A deterministic regression test fixes the generated install ID, places a marker in a pre-existing external install-state folder, and redirects the per-game state path through a directory symlink; the attempted install must fail while preserving that folder and marker unchanged.

Archive inspection, staging and SHA-256 verification open selected files through a no-follow/nonblocking descriptor where supported, compare the opened object with the pre-open file identity, and enforce the archive byte ceiling on the opened file. ZIP readers consume the checked descriptor rather than reopening the archive pathname. A regression test replaces the archive path with a symlink during the open window and confirms preview refuses it without creating the game Mods folder.

Archive and relative-folder path validation also rejects Windows device names (including COM/LPT numbered aliases and CONIN$/CONOUT$) and segments ending in dots or spaces, which Windows normalizes. Steam app-manifest install-directory names pass the same single-component validation before resolution. These rules are tested in the platform-neutral desktop suite so unsafe ZIP names are rejected even when CI runs on a non-Windows host.

Continuous integration now runs the desktop companion and Game Mod Manager Python contract suite on both Ubuntu and a native Windows runner. This improves coverage of the Windows-specific Steam and filesystem target; it still does not replace a real browser/Steam/game installation test on the user's PC.

Windows path resolution must not treat a short 8.3 alias (for example, a user-profile path rendered as `RUNNER~1`) as a symbolic link. The companion now checks every path component with `lstat` for actual symlinks/reparse points, resolves the canonical path, and verifies both names identify the same filesystem object. Steam discovery, selected game roots and archive paths use the same check.

The same component-by-component resolver also handles not-yet-created backup/state paths. It validates each existing directory component, permits canonical Windows short-name aliases after filesystem-identity verification, and carries only the missing suffix forward for later safe directory creation. Existing symlink/reparse and non-directory components are refused.

The managed-install manifest race regression compares canonical paths so it exercises the same test under Windows 8.3 temporary-directory aliases and Unix paths.

Sensitive local reads now verify the complete path chain immediately before opening and again after obtaining the file descriptor. The descriptor's file identity must match the path as resolved after open; this detects a parent directory swapped for a symlink during the open window, not only a final-file swap. Steam metadata and ModInfo.xml use the same checked-descriptor helper as archive preview, staging and checksum reads.

The Game Mod Manager connection panel links directly to the repository's Windows companion README for cloning, setup commands and troubleshooting, so the local companion instructions are discoverable from inside the product.

The companion's `--url` accepts only a bare HTTPS site origin (optional root slash and valid explicit port). Credentials, paths, query strings, fragments, whitespace/control characters and invalid ports are rejected before the local API or cloud pairing starts.

The origin normalizer also follows browser serialization: DNS names are IDNA-encoded and lowercased, IPv6 literals remain bracketed, and the default HTTPS port 443 is omitted. Valid non-default ports remain explicit.


## Local installed-mod dependency diagnostics

The Integrations panel compares each readable `ModInfo.xml` dependency name against the local inventory's detected mod-folder names, internal names and display names using case-insensitive exact matching. It reports names that are not found locally or match more than one mod, while unread metadata and empty dependency declarations remain unknown rather than being treated as proof that no dependencies exist. A declared dependency version is displayed as source metadata only; the companion does not assume a comparison rule or claim that version constraints, game-version support, loading order, security or multiplayer compatibility have been verified.

Install and uninstall rollback records are listed separately from active installs. The local companion reads each record through a bounded, identity-checked file descriptor, refuses symlinks/reparse points, validates the install ID/game/status, caps record count and filename samples, and returns only safe base filenames—not backup paths or game-root paths. The Integrations panel persists the warning across refreshes and explicitly directs the user to preserve local backups and seek manual review; no automatic recovery action is offered.


## Local client manifest draft

The multiplayer comparison panel can draft the client manifest from the currently selected Steam installation's detected root-level `ModInfo.xml` entries. It uses the readable internal mod name when available, otherwise the folder name; unavailable version values become `unknown`, and every execution-side field remains `unknown`. Duplicate IDs are preserved so the comparison validator can flag them rather than silently dropping a mod. The user must review and edit the draft before comparing it with a supplied server manifest. This is not a live server connection or a verification of client/server requirements.


The manifest comparator treats the explicit `unknown` version sentinel as missing evidence, not as a literal version number. When matching client/server entries have either version unknown, it emits a warning that version equality could not be verified and does not report a concrete version mismatch.

Recovery discovery scans all directories permitted by the bounded managed-install history limit, while stopping after the first 51 recovery records to return at most 50 plus a truncation flag. A regression test places a recovery record after 200 earlier install folders to ensure old records are not silently hidden by an arbitrary scan slice.

The recovery-history cap is tested at both layers: the filesystem scanner returns at most 50 records plus one sentinel, and the HTTP bridge exposes only the first 50 while setting the truncation flag when the sentinel exists.

Backups, install rollback restores, uninstall snapshots and uninstall restores are copied from checked file descriptors into exclusive new files. The helper validates the source and destination parent, rejects pre-existing destination paths, verifies file identity after creation and after writing, bounds bytes copied, and removes only its own verified partial output on failure.


## Mod metadata in ZIP previews

Before the user approves an installation, the local companion reads each detected root-level `ModInfo.xml` directly from the selected ZIP, without extracting files. Parsing reuses the bounded UTF-8/XML parser used by installed-mod inspection, rejects DTD/entity declarations, caps each metadata file at 128 KiB, limits dependency declarations to 100 per mod, and inspects at most 200 mods per archive. Oversized, malformed or unreadable metadata is marked unknown without silently blocking an otherwise valid file plan. The UI displays only escaped text fields and explicitly states that declared dependency names and versions are not checked against installed mods or game compatibility.


## ZIP dependency presence checks

For each readable archive ModInfo entry, the preview compares declared dependency names against both the selected installation's inspected mod aliases and other mods included in the same ZIP. The UI distinguishes dependencies already detected locally, included in the incoming archive, not detected, or ambiguous. Matching is case-insensitive exact-name matching across folder/internal/display names. A detected name does not prove the declared version is satisfied; version constraints, load order, game-version support and runtime compatibility remain unverified.
