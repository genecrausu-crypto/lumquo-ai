# Lumquo data restore inventory

This inventory is based on the owner-provided export archive. It contains counts and migration caveats only; it deliberately excludes personal chat contents, email addresses, auth identifiers, tokens, and secrets.

## Application data in the latest CSV exports

| Dataset | Exported rows | Rows matching the one exported Auth user | Rows with no matching exported Auth user |
|---|---:|---:|---:|
| Auth users | 1 | 1 | 0 |
| Auth identities | 1 | 1 | 0 |
| Profiles | 1 | 1 | 0 |
| Threads | 9 | 5 | 4 |
| Messages | 38 | 26 | 12 |
| Subscriptions | 5 | 1 | 4 |
| User roles | 1 | 1 owner role | 0 |
| Chat uploads | 4 | 2 | 2 |
| Videos | 2 | 2 | 0 |
| Video scenes | 0 in the supplied export | 0 | 0 |

The Library also contains a complete JSON data export with the same table families and one Auth user plus one Google identity metadata record. It confirms the owner-matching counts above and provides the complete public application row payloads for a fallback data import. It still omits password hashes and full Supabase Auth identity internals, so it is not sufficient by itself for a faithful Auth restore. A local, owner-only SQL seed has been prepared from this JSON export, but it has not been executed or committed because it contains private conversation contents. The CSVs are later than the earlier 2026-12-10 migration test baseline. The baseline document listed 8 threads, 30 messages, 1 video and 2 uploads; the later CSV export has more rows. The later export also contains rows in several tables whose user IDs are not present in the one-row Auth user export. Those rows must not be assigned to the owner account or imported blindly.

## Authentication limitations

- The Auth user CSV is a metadata export; it does not include an encrypted password hash or the complete set of Supabase Auth columns.
- The identity CSV is also a partial export and does not provide the full identity record required for a faithful Auth restore.
- The owner has now run `pg_restore --list` against the custom-format backup and confirmed `TABLE DATA auth.users` and `TABLE DATA auth.identities` entries. The owner then extracted only those two tables locally with `pg_restore --data-only -n auth -t users -t identities`; the resulting SQL file was 3,064 bytes. A local PowerShell check confirmed the original account email exists, the email is confirmed, and exactly one `google` identity has the same `user_id` as that account. The SQL was not shared, and no raw Auth records have been imported. The archive reports PostgreSQL 17.12 as its source server (pg_dump 18.7), matching the independent destination's PostgreSQL 17.12.0.012 major version. Despite that match, do not restore managed Auth tables blindly; Supabase Auth internals should be recreated through supported Auth APIs.
- Do not silently create a new UUID and remap the owner's application rows. If the backup cannot safely restore Auth, Supabase's supported Auth Admin API can create a user with an explicitly supplied UUID (`auth.admin.createUser({ id, email, email_confirm: true, user_metadata })`). This allows the original application foreign keys to remain unchanged without directly inserting into the managed `auth` schema. After configuring the owner-controlled Google OAuth provider, the owner must sign in with the same Google account; Supabase can automatically link a verified OAuth identity to the existing user when the email matches. Verify the resulting identity's provider and provider ID against the original export before importing application data. If the provider email does not match or identity linking does not occur, stop and reconcile manually. See the official [Supabase Auth user migration guidance](https://supabase.com/kb/guides/migrate-from-auth0) and [identity linking documentation](https://supabase.com/docs/guides/auth/identities). This fallback has not been executed and requires owner confirmation before creating the Auth user or importing private data.

## Storage file discrepancy

The metadata inventory contains four chat-uploads objects:

- Two small objects (2,405 bytes and 5,510 bytes) belong to a user ID that is not present in the exported Auth users. Their file bytes are present in bucket-chat-uploads-files.zip.
- Two 239,074-byte PNG objects belong to the exported Auth user. Their metadata is present, but their file bytes are not present in the supplied storage ZIP or source-code ZIP.

Do not upload the two unmatched files to the owner's account. The two owner PNGs must be re-exported from the original Lovable/Supabase Storage bucket if they are still needed. Their metadata should be restored only if the corresponding object bytes are available, or handled explicitly as missing files.

The separate videos bucket inventory is private and has no stored objects. The app's drawn videos are stored in videos.storyboard JSON rows, not as video files.

## Current destination status

The independent Supabase project has the application schema, RLS policies, helper functions, and private buckets. All application tables are still empty. No Auth users, identities, application rows, or Storage objects have been imported.

## Safe import order

1. Configure the owner-controlled Google OAuth client in Google Cloud and the independent Supabase Auth provider. Never share the client secret in chat or commit it to Git.
2. Use the supported Supabase Auth Admin API to create the original user with the original UUID and confirmed email, then sign in with the same Google account. Verify the linked identity provider and provider ID against the backup before proceeding.
3. Import owner-matching application rows, preserving UUIDs, timestamps, JSON values, and foreign-key order. Run preflight conflict and ownership checks before inserting.
4. Exclude unmatched rows unless their real owners can be recovered and explicitly migrated.
5. Restore the owner's two PNG objects from the original bucket if available, at the exact recorded paths; otherwise keep their rows marked for manual reconciliation and never claim the files are available.
6. Verify counts, ownership, message/thread links, owner role, video storyboards, and private signed-URL access before deploying.

The original Lovable project and database must remain untouched until the independent migration has been tested and approved.