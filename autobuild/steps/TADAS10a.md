# TADAS10a · The two stores: a run, and what outlives it

- Mark: free. Why `pnpm verify` is green without the missing tracks: A module without a caller passes;
  `advertising.planner.changed` needs no registration, and a test shows that the dispatcher settles it.
- Requirements: `node autobuild/steps/tada-checks.mjs req Q41.1401 Q41.1423 Q41.1428 Q41.1430`
- Independent of (contract file, section 7): TADAS02a, TADAS02d, TADAS04a, TADAS04b, TADAS04c, TADAS04e.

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
  `media`, `pending`, `last`, `claims` are opaque JSON.
- **`also`**: `openRun`, `storeStage`, `waitRun` and `endRun` take an optional
  `also: (tx: TenantWriteTx, run: RunRow) => Promise<void>` that runs in the same commit after the run's row was written; it
  throws: nothing is written. **Lock order: the run's row first, `ads_planner_state` last** (contract file, section 5).
- `openRun(db, actor, { cause, causeMark, stage, work?, now, also? })` → `{ run, opened }`: the open run is given back, not
  doubled, also when two open at once; `also` gets `opened` as a third argument and runs in both cases. The deadline is 48 hours
  after `now`.
- `takeRun(db, actor, { now })` → `{ run, leaseId, idleSeconds } | null`, `wakeRun(db, actor, { waitingFor, mark, now })` →
  boolean: **the table decides**, one row lock, one statement of truth:

| State of the run | How it is known | `takeRun` | `wakeRun` for what it waits for |
| --- | --- | --- | --- |
| ready | no lease, no `waiting_for` | gives it; idle = now − `progress_at` | false |
| leased | `lease_until` > now | null | false |
| lease ran out | `lease_until` <= now | gives it; idle = now − `lease_until` | false |
| waiting, end ahead | `wait_until` > now | null | `wait_until` = now, `woken_by` = mark, true |
| waiting, end reached | `wait_until` <= now | gives it; waited = `wait_until` − `waiting_since`; idle = now − `wait_until` | false: it is over |
| waiting without an end | `wait_until` null | gives it; waited = now − `waiting_since`; idle = 0 | as "end ahead" |
| ended, or no run | `status` not `open` | null | false |

  `wakeRun` with another `waitingFor`, with `woken_by` or `cause_mark` as its mark (an entry ends a wait once, the run's own
  never): false. It clears nothing: the next `takeRun` does.
- `takeRun` that gives a run always writes: a new lease of 60 seconds (`LEASE_SECONDS`), `attempt + 1`, the wait cleared
  (`woken_by` stays), `deadline_at` + waited + (idle if above 600 seconds, else 0), and **`progress_at` = now**. So waiting and
  time in which nobody could work cost neither the deadline nor a drop, and each is counted once, also when the worker dies at
  once.
- `storeStage(db, actor, { runId, leaseId, stage, work, set?, now, also? })` → `'stored' | 'lost'`: `attempt` 0, the lease goes;
  `set` is `{ brief?, briefHash?, instructionHash?, planId?, planVersion? }`; `work` above the limit is refused before the
  write. In place of `stage`, `work`, `set` it takes `decide: (tx, run) => Promise<{ stage, work, set? }>`, which runs after the
  run's row was locked and before the write, for a stage whose result rests on rows it must lock. `freeRun` (after an error: the
  lease goes, `attempt` stays). `waitRun(…, { waitingFor, until: string | null, now, also? })`: the lease goes, `attempt` − 1,
  `waiting_since` = now. `countAsk(db, actor, { runId, leaseId, most, now })` → boolean: **adds one before the request is
  made**, never above `most`. `endRun(…, { status, error, set?, summary, now, also? })` empties `work` to the summary. All five
  need the run open and `lease_id` equal to ours, also after its time as long as nobody took the run; else `'lost'` (false) and
  nothing written. All but `countAsk` and `endRun` set `progress_at` = now.
- `work` may be emptied by others: a later track deletes texts of a second source after 28 days (TADQ), also in an ended run. A
  `work` of `{}` and a `brief` of null are therefore valid at any time and read without an error; what a run does then is the
  caller's.
- `replaceSummary(db, actor, { runId, expected, summary, now })` → `'stored' | 'lost'`: only for the tenant's last run, ended,
  whose summary still equals `expected`; the one way to write an ended run (the proposal of TADAS11b).
- `readRun(db, id)`, `openRunOf(db)`, `lastRun(db)`, `clearOldRuns(db, actor, { now })` → `{ more }`: ended over 90 days ago, at
  most 1,000.
- `state.ts`: `readPlannerState(db)` (a tenant without a row: the defaults, version 0);
  `saveStaffValues(db, actor, { values, media, expectedVersion, now, also? })` → `{ version } | 'stale_version'`, the only
  writer of `values`, `media`, `set_by`, `version`; `patchPlannerState(tx, patch, now)` for the other columns, by a function of
  the old value under the row's lock, never a blind write: `patch: (old: PlannerState) => Partial<…>`.
- The caller decides what `attempt` above 5, a passed deadline or a long `idleSeconds` means (TADAS10d).
- Audit rows for open, wait, end and a save of staff; a slice in between is one change with ids and codes only. No `work`, value
  or text enters an audit row or a log.

## Done when

- `runs.test.ts`: **one test per row and column of the table**, with each value it writes, and the five writers with their own
  and with a lost lease in each state; wait 47 hours, take, die, take again: idle small, the deadline moved once; the same after
  a wake; ten retries over an hour move the deadline by no more than the idle time; the same mark wakes once; 25 idle hours are
  told; `replaceSummary`: twice at once, on an older run, on an open one; `also` or `decide` that throws writes nothing; 90 days
  and the 1,000; tenant B's run id reads as not found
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

## From the review of TADAS03a (added 23 December 2026)

- The size checks of the tables measure `jsonb::text`, which puts a space after every colon and comma. A value that `JSON.stringify` makes just under the
  limit (262,144 bytes for `work`; 32,768 for `values` and `refreshed`) can still be refused. Measure the same form, or leave room, and test one value on each side of the limit.
- `media` (20) and `pending` (50) are limited by count only in the tables: the store limits the size of each entry itself, with a test.
