STATUS: DONE

# Repairs after the independent reading of merge 796893e25

25 December 2026. Work in the tree, not committed. Decisions: `docs/DECISIONS.md`, section "TIMPS1, merge of main 44bf6a0d1".

| Finding | What | Red without it |
| --- | --- | --- |
| MUST 1 | `tools/tenant-restore/test/cli.test.ts` expects `intake.stop`, `knowledge.audience` | the old expectation fails against the command |
| MUST 2 | `intakeLimitsOf` reads with `limitOr`: 0 allows none. Every caller compares with the number, so none needed a change; the reader takes 0 as a limit too | 0 projects `answered`; 0 rows ended `done`; `stagePage` wrote the row; a file was taken at 0 bytes; the config case |
| MUST 3 | For an account that is not open the sweep sends nothing, ends a queued or running run of a project untouched for 30 days, and goes on cancelling paused runs and settling | queued, running, paused, cancel requested, settling: 5 cases, in `restricted` (each case runs both stages and stopped at the first) |
| SHOULD 1 | `drops` for both jobs, with a `dropped` that notes the lost event on the run; the list test sees the accounts named at the jobs | the list test showed both under `waits`; `closed-account.test.ts` 8 of 9 cases (one of them, `propose, running`, also because its set-up was still wrong). With `drops` but without the note: 5 of 9, four runs not asked at the first sweep and one `stalled` wrongly |
| SHOULD 2 | `accountNow` (`jobs/intake-run.ts`) asks `accountOpen`, used by the sweep and each slice | nothing was red: `billing_state` already answers no open stage for a closed workspace. The new case is a pin only |
| SHOULD 3 | `scanSource` fails a file with `cannotBeScanned` at once as `scan_failed` | the slice answered `again` |

**The code `stalled`** for the 30 days: the run stood still too long, which is what it already says, and a person starts it again. A run whose import is still at work is left, as before.

**The 8-day clock** was right for a long closing (asked first, then a day). It was wrong when the event the account dropped was the one the sweep had sent the day before: repaired by the note (`asked_at` at the epoch; no migration).

**The wait after an opening**: at most 24 hours, to the next daily `intake.sweep`, plus seconds for the queue. The quiet hour no longer counts for a run whose event was dropped; before that it could miss the first sweep and wait up to two days. A paused run stays paused with its code, and `collect.start` lets it go on (tested). This figure is read from the schedule's code (`claimSchedules`), not measured.

**SHOULD 2, reads of the platform per slice**: the job context has neither status nor stage. A collect makes one read less than before (its limits come from the same two), a proposal one more, at the same time as the other.

## Changed tests

- `sweep.test.ts`: the case that kept a paused run and `handed` rows after 40 unpaid days contradicted the 30 days; three cases take its place.
- `intake-limits.test.ts`: the case of 0 stated the old rule.
- `accounts.test.ts`: reads `namedAccountOf` over `registeredJobs()`; the two intake jobs are in the list of `drops`.
- New: `packages/server/test/intake/closed-account.test.ts` (10 cases, one of them another workspace's run).

No `test/contract` file and no migration changed. `docs/ARCHITECTURE.md` (the sweep, `scanSource`) and one sentence of `docs/design/part-40-core.md` 4.4 are corrected.

## What ran, all exit 0

- The changed test files of the intake and config: 234 tests.
- `packages/server/test/intake` 4,168; `isolation/intake.test.ts` 74; `jobs/accounts.test.ts` 7; `packages/config` 1,810; `tools/tenant-restore` 31.
- Besides: the suites that use `isolation-jobs`, and `packages/server-admin/test/restore/intake.test.ts`: 217 tests.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`.

## Not verified

- The whole `pnpm verify`, the slow tests (`*.slow.test.ts`) and the browser suites did not run.
- The tests call the sweep's handler; that the daily schedule reaches a restricted workspace is shown for another `records` job in `accounts.test.ts`, not for this one.
- Since written: `docs/design/part-40-core.md` 4.5 and 5.4 are corrected too, and the repairs were read independently (below).

## Independent reading of the repairs

25 December 2026, on Opus at high, by the agent that found the six; read only, nothing run. **Safe to commit and push: no MUST, no SHOULD.** All six repaired; the case of SHOULD 2 is a pin only, never seen red. Notes, none of which blocks:

1. A paused run is cancelled after 30 days even when its import is still at work, and its staging goes. Nothing writes `batch_import_id` yet (finding TIMPS1-F7).
2. For an account whose status is `closed` the runner skips the event before `dropped` (`packages/jobs/src/run.ts`), so no note is made: after a reopening a run may miss the first sweep, and one unmoved for 8 days may end `stalled` unasked: visible, and a person can start it again.
3. A process that dies between `dropped` and the end of the event can leave two events for one run. The writes lock the run; a cancel makes two already.
4. A trial's offer that switches `intake.core` off does not call `dropped`: such a run ends `stalled` after 8 days.
