# Review of TIMPS1S10a · The daily clean-up

One defect found and fixed. No frozen contract file is in the step's diff or in this review's, and no file was copied from elsewhere.

## Found and changed

1. **Medium: the clean-up of a big project could run past the transaction limit.** `deleteRows` named its up to 20,000 rows by a list of
   addresses (`ctid = any(array(…))`). When the statistics of the table miss the workspace, the planner reads all its rows and compares each with
   the whole list. With 250,000 staged rows, the default of `intake.rows`, the first commit was then cut off at 10 s and the job failed, so
   nothing after that point was cleaned. With good statistics the planner looks the addresses up and it works, so in production it would
   mostly have cured itself once the table was analysed; a removal soon after a big collect is the likely case. The builder had
   named the size as not measured.
   Now the rows go in the order of the table's key, up to the last one that fits, so each row is compared with one row only.
   Changed: `packages/server/src/jobs/intake-sweep.ts`; one line in `docs/DECISIONS.md`.
   Test: `packages/server/test/intake/sweep.slow.test.ts` (new): 250,000 rows with a key each, for an untouched project, a `stale` table and a
   project that does not exist, and a ledger of 250,000. With the old code two of the four fail with `TransactionTimeoutError`; with the new
   code all four pass. The price: with good statistics such a project takes about 3 s instead of 1.2 s.
   The file is a slow test, as the brief asks for long measures, so `pnpm verify` does not run it.

## Noted, not changed

1. **For S06d: a table may become `stale` while a collect still fills it** (`markStagingStale`), and the sweep may then empty it. The
   end of a table must turn only `staging` into `ready`, never `stale`.
2. **For TIMPS: `intake.load` must clear `asked_at`** whenever it moves a run without `moveRun` or `saveCursor`, for example when it sets
   `batch_import_id`; else a run that moved can count as asked in vain.
3. **Low: a store that hangs instead of failing.** After a project's commit its files, at most 20, are removed one by one without a look
   at the clock. The run can then be cut off at 20 s; what was committed stays, and the next attempt goes on. Read, not tried.

## What was run

| Command | Result |
| --- | --- |
| `pnpm verify`, whole, after the last change of code | exit 0 in 1577 s; 62615 tests passed, 48 skipped, none failed |
| `ERP_SLOW_TESTS=1 pnpm test packages/server/test/intake/sweep.slow.test.ts` | 4 of 4 passed; afterwards only its formatting changed |
| `pnpm test packages/server/test/intake/sweep.test.ts` | 30 of 30 passed, before the last edit of a comment; again in the whole run |
| `pnpm test packages/server/test/isolation/jobs.test.ts packages/server/test/jobs packages/server/test/files` | 12 files, 151 passed |
| `node autobuild/steps/timps1-gate.mjs cases 1`, `fences`, `verify TIMPS1S10a` | ok |
| `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` | exit 0 each |

`.tmp/timps1-verify-TIMPS1S10a.json` is the copy of this run, and the lines `Verify:` and `Added to verify:` of the step's report hold its
numbers. `timps1-gate added` compares with `HEAD`, which holds the test file already, so it prints 0.0 s; the 18.5 s were read from the
copy, as the end minus the start of `sweep.test.ts`.

## Checked by reading, no change needed

- **Stuck runs.** The event goes first; `stalled` needs 8 days without progress and a question between an hour and two days old. Every
  progress through `store.ts` clears the question. A load is left while its import works. `restricted` and `shut` skip the whole part.
- **Settling.** Five minutes after the end of an import, and `again` after five minutes when `settleRun` still waits; it cannot loop.
- **Races.** Each commit locks the project, then asks in a second statement whether the work is still due. New runs take the same lock.
- **The ledger** goes no sooner than 30 days after the run, a removed project's too; keeping it during and after an undo is sound. Links and runs
  stay as long as the ledger does, since the mark is found through the run.
- **Files.** Status in the commit, then the bytes, `deleted_at` last and not within the hour. `files.sweep` asks for `kind = 'attachment'`.
- **Isolation.** The payload is never read; every statement names the run's tenant. The entry's control fails unless A's rows of every part are
  gone, and B's and C's files are checked in the store.
- **Audit and events.** Numbers in the sweep's own entries; ids, states and codes in the events.
- **Deviations.** The column `asked_at` (migration `4004`), the clock of `removeSourceBytes`, settling last and emptying `profiles` are sound and recorded.
