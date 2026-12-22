# TADAS10a · A run's row

- Mark: free. It uses nothing of TADK, TADS, TADW, TADH or TADP, copies and guesses nothing of them, and reads no budget. Why
  `pnpm verify` is green without them: A module without a caller passes; `advertising.planner.changed` needs no registration,
  and a test shows that the dispatcher settles it.
- Requirements: Q41.1401, Q41.1423, Q41.1430. Print them in full:
  `node autobuild/steps/tada-checks.mjs req Q41.1401 Q41.1423 Q41.1430`
- Independent of (may be built beside; contract file, section 7): TADAS02a, TADAS02d, TADAS04a, TADAS04b, TADAS04c, TADAS09a.

## Outcome

A run of the planner can be opened, taken by one worker at a time, moved from stage to stage, put to wait and ended, and a kill
at any point loses at most what was not stored.

## Read

- autobuild/steps/TADA-contract.md (all of it)
- packages/db/migrations/tenant/4140_ads_briefs.sql
- packages/server/src/connectors/oauth/store.ts lines 230 to 440 (a lease with an id, the pattern)
- packages/db/src/write-path.ts lines 255 to 290; packages/db/src/contract.ts lines 800 to 845

## Owns

- packages/server/src/advertising/planner/runs.ts
- packages/server/test/advertising/planner/runs.test.ts, packages/server/test/advertising/planner/runs-two.test.ts

## Do not change

- packages/db/migrations/** (a missing column: `STATUS: BLOCKED`).
- What section 3 of the contract file lists under "Never edited"; every file of another track; autobuild/ but for your report
  and FINDINGS.md.

## Interfaces and what is settled

- A store only: it knows no stage, cause or wait by name, asks no model and queues no job. All take `now: string`.
- `openRun(db, actor, { cause, stage, now })` → `{ run, opened }`: the open run is given back, not doubled, also when two open
  at once. The deadline is 48 hours after `now`.
- `takeRun(db, actor, { now })` → `{ run, leaseId } | null`: 60 seconds (`LEASE_SECONDS`), `attempt + 1`; null when none is
  open, a lease holds, or `wait_until` is ahead. Taking a run whose wait is over moves `deadline_at` by the time it waited and
  clears the wait.
- `storeStage(db, actor, { runId, leaseId, stage, work, now })` → `'stored' | 'lost'`: writes only while `lease_id` is ours,
  sets `attempt` 0 and gives the lease back, so the next slice takes the run anew; `work` above the limit is refused before the
  write.
- `countAsk(db, actor, { runId, leaseId, most, now })` → boolean: **adds one before the request is made**, never above `most`.
  So a kill can cost one counted request without an answer and never one without a count.
- `freeRun` (after an error: the lease goes, `attempt` stays), `waitRun(…, { waitingFor, until, now })` (gives the attempt
  back), `endRun(…, { status, error, planId?, planVersion?, summary, now })` (empties `work` to the summary; a run that is not
  open: `'lost'`), `readRun(db, id)`, `lastRun(db)`, `clearOldRuns(db, actor, { now })` → `{ more }`: ended over 90 days ago, at
  most 1,000.
- The caller decides what `attempt` above 5 or a passed deadline means (TADAS10d): `run` shows both.
- Audit rows for open, wait and end; a slice in between is one change with ids and codes only. `work` never enters an audit row
  or a log.
- Locks: the run's row only, by `for update` inside `commitChange`.

## Done when

- `runs.test.ts`: the life of a run; each function with a lost lease; waiting does not use attempt or deadline; 90 days and the
  1,000; tenant B's run id reads as not found
- `runs-two.test.ts`: twenty workers take one run, one gets it; the first worker comes back after its lease ran out and another
  stored: `lost`, nothing overwritten; two open at once; a stop thrown before and after each commit, then the run goes on and
  `asks` is at most one higher than the answers stored
- the tests use no sleep above 50 ms: the time is an argument
- the other commands of the gate pass: `node autobuild/steps/tada-checks.mjs tests
  packages/server/test/advertising/planner/runs.test.ts packages/server/test/advertising/planner/runs-two.test.ts`,
  `node autobuild/steps/tada-checks.mjs free`, `node autobuild/steps/tada-checks.mjs scope`, and
  `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`
- last, **builder only**: `node autobuild/steps/tada-checks.mjs save TADAS10a` (the full `pnpm verify`; contract file, section
  1) ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`,
  `Size:`

## Out of scope

- The stages, the job, (TADAS10d), when a run starts, pending causes (TADAS10c). Values of staff (TADAS05).

## Review

By an agent that did not see the work, on Opus at high effort. Read each statement as two workers with the worst timing and
different clocks. Can a result be written by a worker that lost its lease? Can a run hang for ever? A reviewer does not run the
full `pnpm verify`.
