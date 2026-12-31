STATUS: DONE

# TS10BS28c: an export of another rule starts over without removing a finished file

## Done when

1. `pnpm test packages/server-admin/test/export-delete packages/server-admin/test/lifecycle/export.test.ts`: exit 0

       Test Files  9 passed (9)
            Tests  73 passed (73)

   Among them, in the new `test/export-delete/other-rule.test.ts` (7 tests), the title of the brief:
   "an export begun under another rule starts over and never takes a finished file".
2. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0 (`verify: ok in 17.2 s`,
   `18.6 s`, `104.7 s`).
3. `node autobuild/steps/ts10b-suites.mjs TS10BS28c`, last, in the background, no code changed since:

       TS10BS28c: packages/server-admin packages/server/test/isolation
       TS10BS28c: green in 738 s
       exit 0

No full `pnpm verify`, as the brief says.

## The red run

Before the repair, 1 failed and 6 passed:

    × an export begun under another rule starts over and never takes a finished file
    AssertionError: the finished file, rule null, phase tables: expected null not to be null

The late worker got its `lease_lost`, but the finished file was gone. The other 6 tests were green before the repair
too: they hold what the removal was there for.

## What was built

`run` of `packages/server-admin/src/lifecycle/export.ts`, for a cursor of another rule:

- **A file stands under the key**: a checkpoint first; only when it is accepted is the file removed. A late worker
  ends with `lease_lost` there and removes nothing.
- **No file there**: nothing is written or removed. The writer begins the unfinished file anew, and at the finish the
  old upload on S3 is ended.
- **The checkpoint keeps the position and progress as they were**, not the new start. A worker that stops before or
  after the removal leaves an operation that is still seen as another rule's, so the next one comes back here.

The tests:

- The late worker: rules none and `EXPORT_RULE + 1`, each in the phases `tables`, `files`, `platform`, `manifest` and
  `finish`. The file is the same byte for byte and the read columns of the operation are the same.
- A finished file of the old rule is replaced, with a stop right before and right after the removal; an unfinished one
  is begun anew. Both on the local store and on the fake S3 store.

## Why not "no removal", as in TS10BS28

I tried it. `finish` takes a file under the key for its own, so the old rule's archive would have ended as this one's.
With the removal switched off, the existing case "starts over from its phase finish when it followed the rule
undefined, and ends without the hash" (`packages/server/test/export/export-secrets.test.ts`) failed. It is unchanged
and green with the repair.

## For the reviewer

**Is there any other place in `src/lifecycle` that removes or replaces a file before the write that proves the lease?**
From reading the code, not from tests:

- **Finished files: none found that a late worker can reach.** `archive.ts` saves before it removes. The cleanup of an
  export reads the operation again and leaves a `done` one alone. The expiry of exports takes only `done` ones past
  their days. The deletion removes exports only past its line, when the tenant is going anyway.
- Two smaller points of the same runner, outside this step, went to the session (taken out of this file by the track session;
  they are with the chain session).

## Deviations

None from the brief. It offers "removes nothing" or "removes only after an accepted checkpoint"; this is the second.

Package search: none, as the brief says. Refused commands: none.

## Skipped

None.
