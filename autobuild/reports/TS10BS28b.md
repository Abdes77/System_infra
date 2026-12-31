STATUS: DONE

A restore now treats the deleted records of a moved type as those of any other type: the preview counts and names them, the
start asks, and what stays deleted is deleted again in the type's own table.

## Done when

1. **`pnpm test packages/server-admin/test/restore` passes with every title of the brief, the older cases unchanged.**
   Run on its own: 32 files, 301 tests passed, exit 0 (217 s). One more test was added to `moved-deleted.test.ts` after that
   run; the whole folder with it is part of the green suites run of item 3. No existing test file was changed.
   `moved-deleted.test.ts` has 12 passing tests: the eight titles of the brief ("the rows a move left behind are neither
   counted nor written" twice, once for the preview and once for the swap) and three more: a later level of the delete rules that
   would reach a restored record of a moved type ends the run; the links of a deleted record are read from column, `extra` and a
   filling column; under the lock only the statement that finds the deletions looks through the table.
2. **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`** exit 0 each ("verify: ok in 18.4 s", "18.9 s",
   "106.6 s"). Lint prints warnings and infos, no error.
3. **`node autobuild/steps/ts10b-suites.mjs TS10BS28b`** exits 0: "TS10BS28b: green in 812 s", over `packages/server-admin` and
   `packages/server/test/isolation`: 8,595 tests, 8,587 passed, none failed, 8 skipped (none of them in the restore folder, where all
   302 passed). No code was changed after it.

## What was built

- `moved-types.ts`: `recordPlaces` and `recordPlacesHere` give the tables of the `json` records (the shared one without the moved
  types, then theirs), `isRecord` and `standsIn` the SQL for them. The typed tables stay out.
- `deleted.ts`: every place the brief lists asks these tables. A deletion carries its table; what was read before the lock is kept
  by table and id.
- `count.ts`: the cursor of the step `deleted` names its table.
- `swap.ts` and `engine.ts` needed no change: they call the same functions, with the shared table of the layout.
- `docs/DECISIONS.md`: five lines `TS10BS28b`.

## Mutations tried

One at a time, each undone, against `moved-deleted.test.ts`. Each of these makes a case fail: the shared table alone in the
preview, in the files, in the deletions, in the rules under way, in the later levels and in the write; rows left behind not left
out of the snapshot page, of the deletions, of the files and links; index entries of moved types dropped; values read from
`extra` alone or from `live` columns alone; the count begun anew at the second table.
In the first round five survived. The filter for rows left behind stood twice in the count (snapshot and live) and twice around
the write (`deletionsSince` and `keepDeleted`), each covering for the other: the second of each pair was removed. The test was made
sharper for the deletions and for a filling column. Then these were tried again and each fails a case.

## Deviations

- **Under the lock**, one statement per table still filters all of the tenant's rows there to find the deletions, as it already did
  for the shared table. No table of records has an index on `deleted_at`, and this step may add no migration. Everything
  after it goes from the deletions by primary key (tested with 4,000 records). In `docs/DECISIONS.md`.
- `deletedToKeep`, `keepDeleted` and `filesNotNamed` still take the name of the shared table, because existing tests call the first
  one so; they add the moved types' tables themselves.

## For the reviewer

- `pnpm test:moved` on `kept-with.test.ts` fails in one existing case, at line 293: it expects an entry of the record index for
  a restored record, and a moved type has none. That file is not in the default set of `test:moved` and the brief forbids changing
  existing cases, so it was left. I did not run it in that mode without this step's change. `kept-again`, `after-restore`,
  `stays-done` and `moved-deleted` passed in the same run (30 of 31 tests).
- `filesNotNamed` uses the same SQL as the preview's count of files; no test fails for its table choice alone.
- Seen, not touched: in `moved-types.test.ts` the case "a restore to before a column was added refuses" calls `runPhase` without
  setting `ddl_pending` on the platform row. In my own test the same calls left the column `requested`, so that case may refuse
  before any column is made.
- Other SQL in `packages/server-admin/src` that names a table of records: `versions.ts`, `stage.ts`, `intake.ts`, `count.ts` and
  `lifecycle/export.ts`. I listed them by a search and did not review them again.

## Existing code

No package search, as the brief says. Reused: `recordTables`, the placements of the transaction, the list of `moved-types.ts`, and the
move and scratch helpers of TS10BS28.

## Skipped

None. No command was refused. No full `pnpm verify` was made, as the gate note says.
