STATUS: DONE

Attempt 2. The code of attempt 1 was in the working tree without a report. I read it against the brief and found nothing
to correct in `catchup.ts`, `bulk.ts` or `kit.ts`. I changed only `catchup.test.ts`, to make it faster (see "Findings").
No file under `autobuild/steps/` was edited.

Verify: exit 0
Verify time: 1713 s

That is the run on the final code: `Test Files 1503 passed | 26 skipped (1529)`, `Tests 57713 passed | 48 skipped (57761)`.
An earlier full run in this attempt, before the last test change, also exited 0 (1799 s). This step skips no test.

## Done when

- **`pnpm test packages/db/test/copy/catchup.test.ts` passes**: yes, `Tests 43 passed (43)`, alone and in the full verify.
  The tenant is inserted in the scratch database and written to with `tenantDbFor(..., 'client', env)`.
  - Records created, updated and deleted through the record store, with index, search, links, versions, unique keys and
    counters; roles and settings through `commitChange`: case "a round makes every table equal". The store has no method
    to restore or erase, so those two are SQL inside `commitChange` with the events `record.restored` and `record.deleted`.
  - Outbox rows processed, failed and settled on the source, `jobs_done` rows and audit rows: same case.
  - A transaction held open across the horizon: its record is not on the target after that round and is after the next.
  - A `final` round while another tenant's transaction is open: a normal round names 0 records, the final one names the 1
    changed record. Then every copied table is equal on both sides and the neighbours are unchanged.
- **A round killed after each of its parts and run again ends equal**: yes. Killed before and after every commit on the
  target, for every copied table, in groups of 4 tables (a child table stays with its parent).
- **Lookups by record id use an index**: yes, for all five tables and both ends of `record_links`, on source and target. The
  test explains the statements of a real round, with fresh statistics. None of the five has to be named as an exception.
- **No wait on a wall clock except the horizon** (`horizonPassed`, at most 20 s); **file at most 30 s, no case over 5 s**: in
  the full verify the file took 20.3 s and its slowest case 1.4 s.
- **Typecheck, lint and check pass**: `pnpm typecheck ok in 95.1 s`, `pnpm lint ok in 7.9 s`, `pnpm check ok in 107.1 s`,
  inside the verify above.

Do the tests notice broken code? I broke `catchup.ts` in five ways, one at a time, and restored it: horizon ignored, no
overlap, open rows of the target not read again, no delete before a write, rows gone from a `whole` table kept. Each one
made 1 to 10 cases fail.

## Findings

- **The test file was over its limit under load.** In the first full verify of this attempt it took 30.6 s (20 s alone).
  Each kill repeats the round for its whole group, so I made the groups smaller (4 tables, was 12), and the single-part
  cases read the catalog once per file. Kill points, tables and assertions are the same.
- **For TS6DS07a: the change log keeps today and the 13 days before** (`feed.expire()`, migration 0600). When more time than
  that passes between saving the horizon and the round that reads from it, changed records are missing from the round
  without an error; only the verification finds them. The runner could refuse to go on from a horizon that old.

## What the reviewer should know

- `catchUpRound` answers `startedAt` by the clock of the source, because the times in the rows come from there. The next
  round gets it as `roundStart`; without `roundStart` the `append` tables are read in full.
- The changed ids are held on the server in a cursor `with hold`; 1,000 at a time come to the process.
- A page of records and a `whole` table each keep one read transaction open on the source while the target is written.
- `signal` stops a round with its reason thrown; the caller runs it again with the same `from` and `roundStart`.
- `enough` follows the brief: fewer than 1,000 ids, or under 30 s.

DECISIONS: TS6DS05: `append` rows are written with `writeRows` (insert or overwrite) and not `on conflict do nothing` as design 2.18 says, because a row taken again by a change time or by `open` has new values.
DECISIONS: TS6DS05: `startedAt` is the source's clock, and a round without `roundStart` reads the `append` tables in full, so a missing start can only cost time.
DECISIONS: TS6DS05: the row that is open on the target and gone on the source is deleted on the target; other deleted `append` rows stay the work of the verification.

Deviations:
- `packages/db/src/copy/bulk.ts` and `bulk.test.ts` (TS6DS04) changed, outside "Owns". The rounds need the same reading,
  throttle and cursor as the bulk copy, so `copyTable` was split into `readTable`, `paceOf`, `cursorBatches` and `batchLimit`,
  and small helpers are exported, instead of writing them twice.
- `removeHoldersSql` in `bulk.ts` got `is true` around its list. With statistics from before the tenant came, PostgreSQL
  could look the whole list up again for every row. `bulk.test.ts` has two more cases for it, and `withOneCatalog` moved
  from there to `kit.ts`. No case was removed.

Skipped: none.

Existing code (rule 14): not searched; this is platform-specific.

After the run `ps -ef | grep -c "[v]itest"` prints 0 and no scratch database of this step is left. `autobuild/state.json` was
already modified when I started; I did not touch it.
