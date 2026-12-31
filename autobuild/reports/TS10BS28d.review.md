# Review of TS10BS28d: an export proves that it holds the operation before it writes to its unfinished file

## Found and repaired

1. **Serious: the guard did not see a stand-still at the start of a slice.** `run` of `packages/server-admin/src/lifecycle/export.ts` started its clock after three questions to the platform database (the tenant, its region, a running deletion). A worker whose lease ended while those were answered took the lease for young, and cut (local store) or replaced (S3) the unfinished file of the next holder: the very fault of this step. The clock now starts before the first wait. Test: a fourth point, "at the start of its slice", under the title "a late worker of an export leaves the unfinished file of the next holder as it is", for both stores; red before the repair (951 bytes of the next holder became 682), green after it. One line in `docs/DECISIONS.md`.

## Written, as the session asked

2. `docs/ARCHITECTURE.md`, "The ops store": both names of an export's file, and `<key>.pending`.
3. `docs/RUNBOOK.md`, "Export a tenant (track T11F)", with a pointer from "Roll a release back": what staff do after going back to a release that does not know the new names. What the builder said was compared, by reading, with the code of `origin/main` (ebb138158a) and is right. Three things were added:
   - a finished export answers `export_expired` there;
   - the deletion of a workspace on S3 ends `done` while the export files with `.r<rule>.` stay;
   - going forward again does not mend it: the old expiry notes `removedAt` without removing the file, the old cleanup clears what was owed, and a deleted workspace is not looked at again.

   The remedy is one removal by name once only the older release runs. The two `aws` commands were not run: there is no bucket here.

## Every call that writes, cuts or removes a file of an export

The table in the builder's report was followed through the code. With the repair above it holds: each call of the writer, `removeExport` after the finish and the removal at the start over come after a claim, checkpoint or renewal less than 30 s old. The cleanup and the expiry run on an operation that has ended.

Also read, without a finding:
- a renewal inside a unit keeps the position and the writer's cursor of the last whole unit, and the unfinished object on S3 still matches that cursor;
- a refused checkpoint reaches the tick as `lease_lost` or `cancelled` through the writer;
- a key opens only for its own operation, and `removeExport` takes ids, never a noted key;
- the access key of the bucket already has the rights the listing needs (`docs/HUMAN_TODO.md`, 2.T11F-1);
- no existing assertion was changed, and no frozen file or path of "Do not change" was touched, by the builder or by me.

## Checks, on the final code

- `pnpm test packages/server-admin/test/export-delete packages/server-admin/test/lifecycle/export.test.ts`: 10 files, 95 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node autobuild/steps/ts10b-suites.mjs TS10BS28d`: green in 830 s, exit 0.
- No full `pnpm verify`: the session runs it (order 1214).
