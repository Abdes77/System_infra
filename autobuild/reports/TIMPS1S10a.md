STATUS: DONE

# TIMPS1S10a · The daily clean-up

Verify: exit 0 in 1538 s
Added to verify: 19.4 s

## Done when

1. `pnpm test packages/server/test/intake/sweep.test.ts` (run together with `packages/db/test/intake-tables.test.ts`): `Test Files 2 passed (2)`,
   `Tests 83 passed (83)`, exit 0; 30 of them are the sweep's. By the brief's list:
   - Each part on the day before and the day after, with a given clock; the ledger at 29 and 31 days, of a removed project too.
   - A load whose import is at work, has ended or is gone; an ended run whose import ended 4 and 6 minutes ago; a cancelled import `settleRun` waits for.
   - Cut off between status and bytes, and between bytes and `deleted_at`: the store fails before or after it removed them. A file dropped within its
     first hour, with bytes put back by the link after that.
   - 20,010 staged rows and a ledger of 20,001: slices of one commit. A project touched between two commits, and one touched between the
     finding and the lock.
   - A second run writes nothing: the helper `sweep` runs every sweep twice and compares the entries and events.
   - The two cases of the TIMPS1S06a review: the event goes first, `stalled` only when it brought nothing; weeks in `restricted`.
   - `files.sweep` leaves source files alone (its SQL asks for `kind = 'attachment'` everywhere; one test proves it).
2. `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/jobs packages/server/test/files`: `Test Files 12 passed (12)`,
   `Tests 151 passed (151)`, exit 0. The entry `intake.sweep` gives A, B and C the same due rows for every part; A's must be gone or ended, B's and
   C's rows and bytes stay.
3. `node autobuild/steps/timps1-gate.mjs cases 1`: `timps1-gate cases: ok`, exit 0.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok` each.
5. The whole `pnpm verify`, once, after the last change of code: exit 0, `Test Files 1586 passed | 26 skipped`, `Tests 62615 passed | 48 skipped (62663)`.
   `timps1-gate added`, `verify` and `fences`: ok.

Five rules were broken for a moment, each put back before the full run. Failing tests: no second look under the lock, 1; the ledger without regard
to an undo, 1; `stalled` without asking first, 4; tables not made `stale` in the first commit, 1; no wait after an import's end, 1.

## Built

- `packages/server/src/jobs/intake-sweep.ts`: `runIntakeSweep(ctx, { clock?, sliceMs? })`, a named function for each part, the daily schedule.
- `intake/store.ts`: `markStagingStale(tx)`; `asked_at` is cleared by every progress. `intake/jobs.ts`: one line.
- `docs/ARCHITECTURE.md`: one paragraph. `docs/DECISIONS.md`: nine lines `- TIMPS1S10a:`.

Rule 14: platform-specific, so nothing was searched or copied. Rule 16: no screen was left out.

## For the reviewer

- **The ledger and an undo.** The brief says 30 days after the run. I also keep the ledger of a load while an undo of it runs and 30 days after that
  ended, since the writes of the undo find their mark there. Rows still `open` or `handed` are never deleted.
- **"A kind without a line is left"** I read as: it gets no event. After 8 days without progress it ends as `stalled` all the same, else it would hang
  for ever and block its project.
- `asked` counts for two days only: an older question may date from before a time in `restricted`.
- The links and runs of a removed project stay, with the project, until its ledger is empty, because the mark is found through the run. So up to
  30 days after the last load, `intake_links` still holds the source's keys and owners.
- When the store fails, all parts still run and the run then fails, as `files.sweep` does, so the queue tries it again.
- Not measured: how long a commit takes on a very large staging table. The biggest test has 20,010 staged rows.

## For later steps

- **TIMPS1S10b**: a run the hook ends needs `finished_at`, else its ledger and a removed project stay for ever; it should clear `asked_at` too.
- **TIMPD**: the sweep asks `RUN_JOBS[kind]`; runs of kind `changes` need `topicOf(run)` in `askOrEndStuck` as well.
- **TIMPVW**: `progress` is cut down to members named `since` and `mark`, wherever they stand in objects; lists are dropped (`marksOf`).
- **T12I**: `markStagingStale` leaves uploaded files and `intake_source_info`, which hold personal data too; they go after the 30 days.
- **TIMPS2**: an undo must be refused once the ledger of its load is 30 days old; the sweep looks again under the project's lock.

Deviations:

- Migration `4004_intake_runs_asked.sql` adds the nullable column `intake_runs.asked_at`; `4004` was kept free for a repair. Without it a second sweep
  of the same day would send the event again, and "asked, and it brought nothing" could not be told. It needs the matching lines in
  `packages/db/src/schema/tenant.ts` and `packages/db/test/intake-tables.test.ts`, which are outside "Owns".
- `removeSourceBytes` in `intake/uploads.ts` has an optional fourth argument, the time its hour is measured from, so that `clock` moves that age too.
- Part 1 ends stuck and paused runs before it settles, not after: the runs that ended just now have rows to settle too.
- A `stale` table also loses `profiles` (examples of values), and its `rows` and `bytes` become 0.
- The test file costs 19.4 s in the whole run, more than TIMPS1S09b's 7.1 s; no attempt was made to cut it down.

Skipped: none.
