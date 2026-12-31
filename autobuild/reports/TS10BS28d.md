STATUS: DONE

# TS10BS28d: an export proves that it holds the operation before it writes to its unfinished file

## Done when

1. `pnpm test packages/server-admin/test/export-delete packages/server-admin/test/lifecycle/export.test.ts`: exit 0, `Test Files 10 passed (10)`, `Tests 93 passed (93)`. The four titles are in `packages/server-admin/test/export-delete/late-worker.test.ts` (16 tests):
   - "a late worker of an export leaves the unfinished file of the next holder as it is" (local and fake S3 store; at the open of the writer, at a later unit, at the finish)
   - "an export whose file is gone says so and can be made again"
   - "a late worker of another rule never writes over a finished export" (both stores; the other rule under the old name and under its own)
   - "an export finished under the old name is still downloaded and expires"
2. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code.
3. `node autobuild/steps/ts10b-suites.mjs TS10BS28d`: `TS10BS28d: green in 898 s`, exit 0 (`packages/server-admin` and `packages/server/test/isolation`), run in the background. No code changed after it. No full `pnpm verify`, as the brief says.

### Red first

- First title, on the code of before: red in five of its six cases (the file was cut back, replaced, or finished under the next holder). The sixth, local store at a later unit, was green, because both workers wrote the same bytes at the same place; the test now also notes every changing call to the store after the stand-still. With the finished code and only the guard taken out, all six are red.
- Third title: red on the code of before, but at the check on the new method `removeExport`, which did not exist; so that run does not by itself show the overwriting.
- Fourth title: red at the new name of the file only. That an export under the old name is downloaded was true before and had to stay true.
- Second title: green on the code of before. The download already looked whether the file is there; the test now holds that.
- A checkpoint inside a unit that wrote the position of the moment, not that of the last whole unit, makes a resumed export count files twice (5 for 3); tried on the finished code, the test of it turns red.

## What was built

- **The guard.** `run` of `export.ts` has `hold()`, the rule of `archive.ts`: half the lease or more over, so save first. `archive.ts` could not share its own without a change (it is bound to its run), so these are a few lines of the same rule. The runner gives its writer a store whose every write, cut and removal calls `hold()` first (`holding`). `tick.ts` is unchanged: the runner knows the age of its lease from `leaseUntil`, `ctx.now` and `ctx.left()`.
- **The rule in the name.** `exports/<tenant>/<operation>.r<rule>.tar.gz`. The old name stays a valid key: an operation of the present rule begun under it ends under it, is linked and expires.
- **What another rule left** stays until the export's own file is finished, then `removeExport(tenant, operation, keep)` of the ops store takes it. The cleanup and the expiry use it too, so what a late worker writes after the end goes with the expiry.

## Cost of the guard

None while the lease is young: an export with pages of one row wrote 0 further checkpoints. When half the lease (30 s) passes at every single page and object, it wrote one more for each table entry and each object, not one per page. At most one is added per 30 s.

## What the person sees when the file is gone

`lifecycle.exportLink` answers 404 `NOT_FOUND` `export_expired`, without a link. The staff app shows "The export failed." under the button (`admin.export.failed`), its text for every failure but a missing storage. Its button always asks for a new export, and that one ends with a file.

## For the reviewer: every call that changes a file of an export

| Call | The write of the holder before it | How old at most, when the call starts |
| --- | --- | --- |
| open of the writer (local: cut or create) | claim, checkpoint or renewal | under 30 s |
| `append` and checkpoint of the writer (pending file, put, parts, start of an upload) | the same, asked before each call to the store | under 30 s |
| finish (rename, put, complete; then removal of `.pending`, abort of other uploads) | the same, asked before each of these | under 30 s |
| removal of what is left after the finish (`removeExport`) | the same, asked once before it | under 30 s |
| start over from another rule: a finished file under this rule's own name | a checkpoint right before it | just written |
| `cleanup` | the end of the operation (`failed` or `cancelled`), which is final | any age; nobody holds it any more |
| `exportExpiry` | the end of the operation (`done`), which is final | 7 days or more |

What stays, as with `hold()` of `archive.ts`: a worker stopped between the check and the call itself, or inside one call (a part of 8 MiB, the list and removal of `removeExport`), is not seen until the next call.

## Deviations:

- A finished file under the name of this very rule, met by a cursor of another rule, is still removed at the start over, behind a checkpoint. The tests of TS10BS28c require it, and it can only be there when the releases changed twice under one operation. Files of other rules, under their names, are not touched before the own file is finished.
- The expiry goes by the ids of the operation and no longer compares the noted key; the isolation tests on foreign keys pass unchanged.
- `EXPORT_LEASE_MS` repeats `LIFECYCLE_LEASE_MS`, because `tick.ts` imports the runners; a test holds them equal.
- `docs/ARCHITECTURE.md` (the ops store) still names only the old file name. It is outside "Owns", so it was left.
- No package search: the step is specific to this platform.

## Skipped:

None.
