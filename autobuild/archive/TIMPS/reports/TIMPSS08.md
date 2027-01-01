STATUS: DONE

# TIMPSS08: The load

The job `intake.load` (`packages/server/src/jobs/intake-load.ts`) and its steps (`packages/server/src/intake/load.ts`) are new, with `packages/server/test/intake/load.test.ts`. The job is registered and woken by its own topic and by `records.import.done|fail|cancel`.

## Done when

**1. The step's tests.** `pnpm test packages/server/test/intake/load.test.ts`: `Test Files 1 passed (1)`, `Tests 44 passed (44)`. Every run is started with `startLoad` after the real preview; T06C's real job writes the rows.

| Asked for | Test |
| --- | --- |
| Three tables with references, one to itself | "writes three tables in the order references need …" |
| Two levels, stopped between the two commits | "between its two commits …" |
| A stop at every commit | "after any commit …": 29 stops, one after each commit of the load and of its imports; each ends `done`, 5 records, 5 links, 5 imports, one history row a command id |
| Between T06C's write and its progress, `create` and `upsert` | the same test (stops after `record.create` and `record.update`); and "between the write of a row and the progress of a %s batch …", where the import is then cancelled |
| New rows and updates in one table | "writes new rows and updates of one table …" |
| May create but not read | "writes the new rows of a person who may create but not read" |
| Right to create lost, field lost, `records.csv` off, person leaves, account not open | "between two batches", 6 tests |
| The same file twice, a default stays | "changes nothing with the same file again …" |
| An older import still running, then `outdated` | "an older import is at work …" (settled by the load, and by somebody else) |
| An ordinary import; an export; two members | "beside others" |
| An option changed during the load (and the project's plan) | "an option and the plan of the project change …" |
| A forged event of each topic | "a forged `records.import.%s` …", "a forged event of its own topic …" |
| Every end, then a new preview and load | "every end leaves what a new preview goes on from", 11 ends: 0 twice, 0 lost |

**2. The other tests.** `pnpm test packages/server/test/intake packages/server/test/isolation/jobs.test.ts packages/server/test/jobs/accounts.test.ts`: `Test Files 137 passed (137)`, `Tests 7709 passed (7709)`.
More than asked, before the last small edits (the topics as constant texts, a comment, the phase name): `test/limits`, `test/import-schedules`, `test/jobs`, `test/isolation/intake.test.ts` of the server, `test/restore/intake.test.ts` of server-admin and `packages/jobs`: 59 files passed and 1 skipped, 791 tests passed and 3 skipped. The skips are not mine.

**3. Checks.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `node autobuild/steps/timps-gate.mjs owns TIMPSS08`: `timps-gate owns: ok`. The full verify was not run (out of scope).

**4. Faults.** 27 planted one at a time against `load.test.ts` and removed; every one is red. Of the brief's:

| Fault | Red |
| --- | --- |
| The cursor not carried along (`ENDING`, mark and place together) | 36 |
| A batch handed over after the end was decided | 4 with the whole guard off; 2 with only the cursor not compared |
| One commit for the whole turn | 5, planted as "the next batch prepared before the last one is settled" |
| An open row given a new command id | 19 |
| New rows as `upsert` | 5 |
| The import's end read from the topic | 3 |
| `asked_at` kept (in `saveState`) | 1 |
| `settleEarlier` not asked | 2 |
| The plan of the project | 1 |
| Access read once a run (in `ownerNow`) | 2 |

- `ENDING` alone dropped from a `saveCursor` was not planted: the guard refuses the commit as soon as `ENDING` stands there, so no `saveCursor` of this job meets one.
- One fault was green at first (the wait for an older run dropped the mark) and is red since I added an assertion.
- In the first round "it stands still for days" also timed out beside three of the guard faults (the 4 and 2 above count it). The cause was my test: imports left by a failed test before it kept the sweep waiting. It is repaired; the guard faults were not run again after that.

## How it works

- The cursor keeps `place` (`step`, `after`), `done`, `total` and `waited` beside `mark`, `ending` and `verify`. The commit that ends a turn compares cursor, `batch_import_id` and the cancel with what the turn read; anything else is `Overtaken`: nothing is written and the job looks again. That is also the guard for `ENDING`.
- An import that is queued or running ends the turn without `again`, since its end wakes the job. One ended from outside a moment ago is `again` after 10 s.
- Cancel, `no_access` and `internal` are ended inside `beforeEnd`, with report and notice in that commit.

Outside Owns: packages/server/src/intake/settle.ts, `setRefused` and `addIssues` are exported and take the few members they need of a row (`RowPlace`), so that a row `prepareBatch` skips ends by the same code as a refused one instead of by a copy. What they do is unchanged.

Deviations:
- `imports_off` is asked once a batch with rows is ready, so a load with nothing left to write still ends `done`. Also new: when `records.csv` is switched off while a batch waits, the next turn cancels that import and ends as `imports_off`, instead of waiting 7 days for its sweep. Nothing wakes the load for it: that turn comes from the sweep, a cancel or another event.
- What a row loses only at the load (a reference to a row the store refused) is written to its `issues`, so that the report counts it.
- The reading back ends the load without sums (`written` null) when its cursor passes half of the 1 MB, so that `ENDING` always fits.
- The phases are called `write` and `verify`.

Limits:
- If the process dies after `settleEarlier` settled rows and before the run ended, the next turn hears `none`. New rows that have a link by then still end the load as `outdated` (`prepareBatch`); updates are skipped as `changed_here`. Nothing is written twice. By reading, not tested.
- The ends by the sweep (`stalled`) send no notice: S10b.
- `docs/DECISIONS.md` may not be changed by this step (`timps-gate.mjs owner`: no). For S13a: its lines are the first three deviations; `tools/test/count-baseline.json` gets the new file with 44 tests.

Skipped: none; no live check belongs to this step. The attack cases of the load wait for the procedures (S09b).

Existing code (rule 14): nothing was searched and no dependency added; the step is specific to this platform. Reused: `workOnRun`, `finishLoad`, `settleImport`, `settleEarlier`, `prepareBatch`, `handOver`, `verifySlice`, `reportOf`, `loadNotice`.
