# Review of TWS1S06 "Pictures of a site"

Verify: exit 0 in 3873 s

(`.tmp/verify-TWS1S06-review.out`: `verify: ok in 3873.1 s`, `VERIFY EXIT 0`; 2296 test files passed, 34 skipped; 92026 tests passed, 63 skipped. One full run, no red test, no code changed after it.)

Before it: `erp_test` dropped, `pnpm db:setup`, `pnpm db:migrate`, `vacuum analyze`, `apps/client/test/page-data-settings.test.tsx` alone (12 passed). 0 test tenants before and after: `platform.tenants` did not exist yet, so `prune-test-tenants.mjs --all` exits 1.

## Problems found and fixed

Both let a file go that a committed row names. The damage is lasting: `siteImage` answers `null` for that picture, and `putSitePicture` answers `existing`, so putting it again does not repair it.

1. **Serious, rare: a drop while the change was still open deleted the files, and the row came afterwards.** `dropStoredPicture` read the rows without waiting. When a caller loses the connection at the commit, it has an error while the database still commits; the drop then sees no row. Shown by running: 0 of 4 files left beside a committed row.
   - Fix: `addSiteImage` and `dropStoredPicture` take one advisory lock of that very picture, keyed by its first file id. Every put makes new ids, so different puts never wait for each other. When the wait runs into the time limit, the files stay.
2. **Serious: the same stored picture could be added again after it was dropped.** Change fails, drop, the caller repeats the change with the same `StoredPicture`: the add answered `repeated: false` and wrote a row for deleted files.
   - Fix: a dropped picture is refused with `SitePictureError('gone')`, or gives the id of the picture the site has by then. The caller puts it again.
   - Limit: the mark lives in the process and on the list `sizes`. A `StoredPicture` sent through JSON (a job's payload) loses it. No caller does that today.

Changed: `packages/server/src/sites/images.ts`, `packages/server/test/sites/images.test.ts` (6 new cases), one line at the end of `docs/DECISIONS.md`. The interfaces are unchanged.

## The two points asked for

**`storage_bytes`: right, no code change needed; it had no test, now it has one.** The new case runs `measureTenantUsage` and reads the value back from `platform.usage_daily`:

- eight adds at once: the four files count once, before and after the seven repeats are dropped; an ordinary repeat adds nothing;
- files put but not added, a failed change and a dropped picture count nothing;
- the same picture at a second site counts again, because it is stored again.

**Races: can a file that a committed row names be deleted?** Before the fix yes, in the two ways above. After it, no order I tried does it:

| Case | Result |
| --- | --- |
| One add fails while the other waits for it | The other becomes the picture; both dropped twice at once, 4 files stay |
| One add answers `repeated` while the other commits | One row; the second's files go when dropped |
| The drop is forgotten | 4 extra files stay, never served, not counted; the picture is whole |
| The drop is called twice, or for the winner | Nothing of the picture goes |
| Another site's picture of the same content | Stays; adding one put at two sites fails (`23505`) |
| Another tenant's picture | Stays (the builder's isolation case) |

## What I ran

- The new race cases against the builder's code: 2 red (the two problems). Against the fix: green.
- `pnpm test packages/server/test/sites/images.test.ts packages/server/test/isolation/sites.test.ts packages/server/test/files`: 12 files, 126 tests passed.
- A stress test, not kept: 60 rounds of 10 adds at once on two sites with random failures, early, double and forgotten drops, and retries. The builder's code broke in round 0; the fixed code passed all 60.
- Seven mutations, each red, all taken out: the lock in the drop, the dropped mark, the check of named files, `site_id` in the lookup, status and size of the `file_objects` row, the choice of width. The mutations of status and size also turn the storage test red.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok. The typecheck of `packages/server` also with `tsc` directly, past the cache.

## What I read

- The brief, the builder's report, the diff, `sites/images.ts`, `index.ts`, `serve.ts`, migrations 0305 and 4507, `usage-sweep.ts`, `limits/quota.ts`, `object-store.ts`, `files/system-file.ts`, and the write path and transactions of `packages/db`.
- Callers: the new functions have none outside the tests yet (TWS4, TWS11, S08a2 and S09 will call them).
- The other users of `file_objects`, by search and in the relevant parts: attachments, `readFile`, the file jobs, kept files, assistant files, the staff export and the restore. Those that serve, attach or clean up files ask for their own kind, so none gives out or removes a `site_image`.
- Widths: only whole numbers from 1 to 1,920 reach the database or the store, and only stored files are read, so no width costs extra memory.
- A process stopped between the files and the row leaves files that no row names: never served, removed with the tenant, not counted in `storage_bytes`. Nothing cleans them up earlier.

No file was copied from elsewhere, and no frozen contract file was changed.

## For the chain session

- TWS4, TWS11, S09: after `dropStoredPicture` a retry starts with `putSitePicture` again. Call the drop with no transaction open: inside the change it would wait for its own caller until the time limit. Do not pass a `StoredPicture` through a job's payload.
- S09: nothing here asks the storage quota. The procedure that adds a picture has to call `checkQuota` for `storage.bytes`.
- After a tenant restore, pictures added since the snapshot are still served but have no `file_objects` row, so `storage_bytes` and the staff export miss them. This follows from the brief (item 2).
- Nothing to report against the paths the builder was not allowed to change.
