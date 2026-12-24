# Lumquo data restore inventory

This inventory is based on the owner-provided export archive and the completed restore into the independent Supabase project. It contains counts and migration caveats only; it deliberately excludes personal chat contents, email addresses, auth identifiers, tokens, and secrets.

## Application data in the source export

| Dataset | Exported rows | Rows matching the exported Auth user | Rows with no matching exported Auth user |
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

Only rows belonging to the single verified owner account were restored. Records with unmatched user IDs were excluded; they were not reassigned to the owner.

## Authentication and ownership mapping

- The backup contained one confirmed Auth user and one Google identity. A local, read-only extraction verified the original account metadata and matching Google identity.
- The independent project was configured with the owner's Google OAuth client. The owner successfully signed in through Google, and the resulting Supabase identity was verified against the Google identity in the backup.
- Supabase assigned a new Auth user UUID in the independent project. To preserve the active, verified login, the owner-matching public application rows were safely remapped to that authenticated user ID during import. The managed `auth` schema was not directly modified, and raw Auth tables, sessions, refresh tokens, and audit logs were not imported.
- This is an ownership-preserving application-data migration, not a byte-for-byte Auth database restore. The Google login was tested successfully in the independent deployment.

## Restored application data

The following owner data is now present in the independent Supabase database:

| Dataset | Verified restored rows |
|---|---:|
| Profiles | 1 |
| Owner roles | 1 |
| Subscriptions | 1 |
| Threads | 5 |
| Messages | 26 |
| Videos | 2 |
| Video scenes | 0 |
| Chat uploads | 0 |

All 26 restored messages reference one of the five restored threads. The user confirmed that the old conversations are visible in the independent Lumquo deployment after signing in and refreshing.

The restored subscription row is application data only. It has a `standard` plan/status record but no Stripe customer or subscription IDs; this does not establish an active paid Stripe subscription.

## Storage file discrepancy

The export contains four chat-upload metadata records:

- Two small objects (2,405 bytes and 5,510 bytes) belong to a user ID not present in the exported Auth users. Their file bytes are present in the separate storage ZIP, but they were correctly excluded.
- Two 239,074-byte PNG objects belong to the owner. Their metadata exists, but their file bytes are absent from the supplied storage ZIP and source-code ZIP.

No upload metadata was imported without the corresponding verified file bytes. The two owner PNGs remain unrecovered and will need to be re-exported from the original Lovable/Supabase Storage bucket if they are still needed.

The videos bucket inventory contained no stored objects. Two completed animated-video records and their storyboard JSON were restored to the database, but the generated video binary files were not included in the supplied archive and are not restored. Their storage paths remain unset. The source export contained no `video_scenes` rows.

## Import safeguards and verification

- The import was executed only against the independent Supabase project.
- A preflight check confirmed the authenticated owner, verified Google identity, and absence of conflicting owner application rows before the import. The automatically-created profile was updated with the backup profile data.
- The restore SQL was adapted locally to use the current authenticated user's UUID. It was not committed to Git because it contains private row data.
- Post-import counts were checked, and all 26 messages were verified to have valid thread references.
- The owner independently confirmed that the restored conversations appear in the running deployment.

## Remaining data recovery

1. Recover the two owner PNG object bytes from the original storage bucket, if they are still needed; then restore only those verified objects and their metadata.
2. Recover the generated video binaries from the original system, if available. The restored video/storyboard records remain useful without them, but playable source files are not currently present.
3. Keep unmatched records excluded unless their real owners can be independently identified and explicitly migrated.

The original Lovable project and database remain untouched. Do not delete or disconnect them until the independent migration is fully tested and the owner explicitly approves cutover.
