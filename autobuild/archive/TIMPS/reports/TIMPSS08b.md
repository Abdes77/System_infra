STATUS: DONE

# TIMPSS08b: How a load ends

`packages/server/src/intake/load-end.ts` is new; `intake/store.ts`, `jobs/intake-run.ts` and `jobs/intake-sweep.ts` are extended. However a load ends, its import is over first, then every row is settled, then the run ends.

F7: closed. `endUnused` asks `IMPORT_OVER` for paused runs too, and a load is settled before the sweep ends it. While an import may still write, the load stays active, and with it its staging. The staging of a load that has already ended also stays until none of its rows is `open` or `handed` (`ALL_SETTLED` in `sweepStaging`). S13a marks TIMPS1-F7 as settled in FINDINGS.

## Done when

**The three test files.** `pnpm test packages/server/test/intake/load-end.test.ts packages/server/test/intake/sweep.test.ts packages/server/test/intake/closed-account.test.ts`: `Test Files 3 passed (3)`, `Tests 78 passed (78)`. Loads come from `handOver`. T06C's real job writes the first of three rows, then the end comes. Each end is compared with exactly: 1 written, 2 refused, 1 link, the state of the import.

| End | Test |
| --- | --- |
| cancel, also of a paused load | "cancelled by its person …", "cancelled while paused …" |
| access lost, also when the person is back during the wait | "the person is no member any more …" |
| last attempt, import at work or over | "the last attempt failed …" (two) |
| import cancelled in the ordinary list | "the import is cancelled in the ordinary list …" |
| failed with each code, another code, none | "the import failed with %s …" (eight) |
| `expired` by T06C's real sweep, found by ours | "an import its own sweep ended tells nobody …" |
| `restored` | "a load a restore ended is settled by the sweep" |
| `stalled` | "ends one as `stalled` only when …", "a turn that comes while the sweep waits …" |
| F7 | sweep.test.ts: "a paused load is left …", "nor goes the staging …" |
| the account closes between the end of the import and the turn | closed-account.test.ts: "a load whose import ended just before …" |

**The other jobs.** `pnpm test packages/server/test/intake packages/server-admin/test/restore/intake.test.ts packages/server/test/isolation/jobs.test.ts packages/server/test/jobs/accounts.test.ts`: `Test Files 134 passed (134)`, `Tests 7623 passed (7623)`. The last two paths are mine.

**Checks.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `node autobuild/steps/timps-gate.mjs owns TIMPSS08b`: before this report it asked only for the line "Outside Owns:" below. The full verify was not run (out of scope).

**Faults.** 14 planted one at a time in the source and removed; each turned at least one test red. The brief's six: the end not settled (8 red; 21 when `settleRun` is not called at all); the import left at work after a cancel (8); `beforeEnd` not called for `internal` (3); the run ended while `settleRun` says `done: false` (the first of these); F7's question left out (2, and 1 for the staging); a load asked again while its import runs (3).

**What the tests do not do.** The lost membership is a stand-in for `recipientAccess` that answers null. The codes of a failed import, but for `expired`, and the state a restore leaves are written with SQL as T06C's job and the restore hooks write them.

## A wait on the last attempt

The event is not lost. `workOnRun` answers `again` instead of throwing, so for the runner the attempt did not fail: it queues a new job for the same event, with all its attempts, and the event stays open. Shown through the real runner: "is not lost by a wait on the last attempt …". The error of that attempt is then not reported by the runner, so `workOnRun` logs it, scrubbed.

If `finishLoad` itself throws on the last attempt, the run stays active and unsettled rather than ending unsettled; the sweep asks it again once its import is over. By reading, not tested.

## What the next steps call

- `workOnRun(ctx, 'load', work, { beforeEnd: (at, to) => finishLoad(ctx, at, to) })`. `at.batchImportId` is new.
- The job's own ends: `const to = endOfImport(await settleImport(…))`, null when the load goes on; then `finishLoad(ctx, at, to)`; on `'end'` the run is ended, else the answer is returned.
- **S08: the end that was decided stands in the cursor under `ENDING`** from the first `finishLoad` on, and `workOnRun` goes on with it instead of calling `work`. Without that, the import we cancelled ourselves would make the next turn say `cancelled` instead of `internal`. So (1) `saveCursor` replaces the whole cursor: carry this member along like `LOAD_MARK`; (2) the commit that hands a batch over must refuse when `endingOf(cursor)` is not null, since a slice the runner cut off may still be running.
- **S08 and S09, the notice**: `workOnRun` ends a cancel, `no_access` and `internal` without a notice, and the sweep `stalled` too. For the first three, S08 can end the run itself inside its `beforeEnd`, with the notice in that commit, and then answer `'end'` (tested: "a caller that ends the run itself …"). `stalled` has no such place.
- Cancelling an import at work takes at least 30 s (`CANCELLED_WRITES_MS`), in turns of 10 s. A test that needs the end ages `finished_at` (`oldEnd` in load-support.ts).
- Until S08 registers `intake.load`, a cancel of a load queues a topic nobody takes, as TIMPSS01 says.

Outside Owns: packages/server/test/intake/load-support.ts, new: the load that all three test files need, and the stand-in for the turn of `intake.load`.

Deviations:
- The end kept in the cursor (`ENDING`) is not in the brief; the reason is above. The sweep writes it too before it settles, so a turn that comes in between ends the load instead of writing rows that were refused.
- `cancelRun`: a paused load goes back to `queued` with the cancel noted, instead of ending on the spot with its import at work. Other kinds end as before.
- The sweep settles without `knownOf`, as `settleEarlier` does: the run stood still for days, and a hash made with the rights of today may say more than the record holds. The next import writes those rows once more.
- A load that was already ending when it stood still keeps its code instead of `stalled`.
- In sweep.test.ts the case "while their import is at work …" no longer sets and deletes `RUN_JOBS.load`: the line is there now, and the delete would have removed it for the tests after it. Nothing asserted changed.

For S13a: `docs/DECISIONS.md` belongs to that step (`_common.md`). Its lines are the first four deviations.

Skipped: none; no live check belongs to this step.

Existing code (rule 14): nothing was searched and no dependency added; the step is specific to this platform. Reused: `cancelImport`, `settleRun`, `knownOf`, `commitInSlice`, `saveCursor`, `moveRun`.
