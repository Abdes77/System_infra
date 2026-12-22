# TADAS10a · The two stores: a run, and what outlives it

- Mark: free. Why `pnpm verify` is green without the missing tracks: A module without a caller passes;
  `advertising.planner.changed` needs no registration, and a test shows that the dispatcher settles it.
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1401 Q41.1423 Q41.1428 Q41.1430`
- Independent of (contract file, section 7): TADAS02a, TADAS02d, TADAS04a, TADAS04b, TADAS04c.

## Outcome

A run of the planner can be opened, taken by one worker at a time, moved from stage to stage, put to wait, woken and ended,
together with what outlives it in one transaction; a kill at any point loses at most what was not stored.

## Read

- autobuild/steps/TADA-contract.md, autobuild/steps/TADA-names-free.md
- packages/db/migrations/tenant/4140_ads_briefs.sql
- packages/server/src/connectors/oauth/store.ts lines 230 to 440 (a lease with an id, the pattern)
- packages/db/src/write-path.ts lines 255 to 290; packages/db/src/contract.ts lines 800 to 845

## Owns

- packages/server/src/advertising/planner/runs.ts, packages/server/src/advertising/planner/state.ts
- packages/server/test/advertising/planner/runs.test.ts, packages/server/test/advertising/planner/runs-two.test.ts,
  packages/server/test/advertising/planner/state.test.ts

## Do not change

- packages/db/migrations/** (a missing column: `STATUS: BLOCKED`).
- The contract file, section 3, "Never edited".

## Interfaces and what is settled

- Stores only: they know no stage, cause or wait by name, ask no model, queue no job, and take `now: string`. `work`, `values`,
  `media`, `pending`, `last` are opaque JSON.
- **`also`**: `openRun`, `storeStage`, `waitRun` and `endRun` take an optional
  `also: (tx: TenantWriteTx, run: RunRow) => Promise<void>` that runs in the same commit after the run's row was written; it
  throws: nothing is written. **Lock order: the run's row first, `ads_planner_state` last** (contract file, section 5).
- `openRun(db, actor, { cause, causeMark, stage, now, also? })` → `{ run, opened }`: the open run is given back, not doubled,
  also when two open at once; `also` gets `opened` as a third argument and runs in both cases. The deadline is 48 hours after
  `now`.
- `takeRun(db, actor, { now })` → `{ run, leaseId, idleSeconds } | null`: 60 seconds (`LEASE_SECONDS`), `attempt + 1`; null when
  none is open, a lease holds, or `wait_until` is ahead. A wait with `wait_until` null can be taken at any time: the caller
  looks whether what it waits for is there and else waits again. Taking a waiting run clears the wait and moves `deadline_at` by
  the time waited. `idleSeconds` is the time since `progress_at` or the end of the wait, whichever is later; above 600 seconds
  `deadline_at` moves by it too, so that time in which nobody could work (a switch, a stopped worker) is no failure.
- `wakeRun(db, actor, { waitingFor, now })` → boolean: ends a wait for exactly that before its time.
- `storeStage(db, actor, { runId, leaseId, stage, work, set?, now, also? })` → `'stored' | 'lost'`: writes only while `lease_id`
  is ours, sets `attempt` 0 and `progress_at`, and gives the lease back; `set` is
  `{ brief?, briefHash?, instructionHash?, planId?, planVersion? }`; `work` above the limit is refused before the write.
- `countAsk(db, actor, { runId, leaseId, most, now })` → boolean: **adds one before the request is made**, never above `most`.
- `freeRun` (after an error: the lease goes, `attempt` stays), `waitRun(…, { waitingFor, until: string | null, now, also? })`
  (gives the attempt back), `endRun(…, { status, error, set?, summary, now, also? })` (empties `work` to the summary; `'lost'`
  for a run that is not open or not ours), `readRun(db, id)`, `openRunOf(db)`, `lastRun(db)`, `clearOldRuns(db, actor, { now })`
  → `{ more }`: ended over 90 days ago, at most 1,000.
- `state.ts`: `readPlannerState(db)` (a tenant without a row: the defaults, version 0);
  `saveStaffValues(db, actor, { values, media, expectedVersion, now, also? })` → `{ version } | 'stale_version'`, the only
  writer of `values`, `media`, `set_by`, `version`; `patchPlannerState(tx, patch, now)` for the other columns, by a function of
  the old value under the row's lock, never a blind write: `patch: (old: PlannerState) => Partial<…>`.
- The caller decides what `attempt` above 5, a passed deadline or a long `idleSeconds` means (TADAS10d).
- Audit rows for open, wait, end and a save of staff; a slice in between is one change with ids and codes only. No `work`, value
  or text enters an audit row or a log.

## Done when

- `runs.test.ts`: the life of a run; each function with a lost lease; a wait with and without an end, woken early, woken for
  something else; waiting and 25 idle hours cost neither attempt nor deadline; `also` that throws writes nothing; 90 days and
  the 1,000; tenant B's run id reads as not found
- `runs-two.test.ts`: twenty workers take one run, one gets it; the first worker comes back after its lease ran out and another
  stored: `lost`, nothing overwritten; two open at once; a stop thrown before and after each commit, then the run goes on,
  `asks` is at most one higher than the answers stored, and run and state never disagree
- `state.test.ts`: version, stale version, two saves at once: one wins; two patches at once: both are in; a save of staff and
  the end of a run at once: no deadlock, both kept
- the tests use no sleep above 50 ms: the time is an argument
- every command of `node autobuild/steps/tada-checks.mjs gate TADAS10a` passes, last of all your `save TADAS10a` (contract file,
  section 1); the report has `Rule 14:`, `Provides:`, `Size:` and the line `Verify: exit 0 in <s> s`

## Out of scope

- The stages and the job (TADAS10d), when a run starts (TADAS10c), the shape of what staff set (TADAS05).

## Review

By an agent that did not see the work, on Opus at high effort. Read each statement as two workers with the worst timing and
different clocks. Can a result be written by a worker that lost its lease? Can a run hang for ever? Can a kill leave the run
ended and the state old?
