# Diagnosis: why publishing stopped updating the live site

## What I could confirm
- Live site last updated **2 Dec 15:04 UTC**; there are unpublished changes (0256dc4, 7bee364, 178fa24).
- I do **not** have access to the publish/deployment log itself, so I cannot quote the exact message the publish pipeline printed. The findings below come from re-running the same checks locally and reading the database.
- The app code builds cleanly in the preview, so the **build step is not the cause**.

## Most likely failing step: database migration (pre-flight check)
Running the migration consistency check (`drizzle-kit check`) on the current main fails with:

```text
[drizzle/migrations/meta/0017_snapshot.json, 0018_snapshot.json, 0019_snapshot.json,
 0020_snapshot.json, 0021_snapshot.json] are pointing to a parent snapshot:
 drizzle/migrations/meta/0017_snapshot.json/snapshot.json which is a collision.
```

- Snapshots 0017-0021 all have the same id (8fda53c0...) and prevId (3fab1735...). They were committed this way on 9 Nov (fbfd654), so this alone does not explain why 2 Dec published fine — but it makes the migration step fail before any SQL runs.

## Second issue: migration 0026 edited after it was applied
- The database already records 0024-0027 as applied (rows 25-28, last created_at 1793320000000 = 0027).
- Commit 178fa24 then **rewrote 0026 and 0027** (role compared as text) to fix the earlier error `unsafe use of new value "admin"` (Postgres: a new enum value can't be used in the same transaction that adds it). That was the original migration failure in 0026_migration.sql on 4 Dec.
- Because the files now differ from what was applied, the migrator treats them as "edited"; their SQL won't re-run, but the hash mismatch can also fail the publish migration verification.

## Not the cause
- Security scan: not checked as blocker yet; publish reports scan blocks by name, and none was reported in this chat.
- Upload: no sign it was reached.

## Proposed fix (after you approve, needs build mode)
1. Give snapshots 0018-0021 unique ids and a proper prevId chain (0017 -> 0018 -> ... -> 0021 -> 0022), keeping SQL untouched.
2. Use the migration-history repair tool to reconcile 0026/0027 recorded hashes with the edited files (no SQL re-run; the database already has the admin role and functions — verify first).
3. Re-run `drizzle-kit check` until clean, then publish once and confirm the new asset name on the live site.
