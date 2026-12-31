STATUS: DONE

# TAB3S09b: the watch of a tenant's tests, and the winner in place of a stopped old version

Verify: exit 0 in 1407 s

The hourly job has two new steps. `returns` runs first and takes back every wanted winner. `watch` runs after `recheck`, makes the next move of each open test and then confirms the tests for 3 hours. In both homes a watched winner now stands in for the old version when a limit stops that one.

One point of "Done when" could not be met word for word: a confirmation leaves one audit row and one outbox entry per run (first point under Deviations).

## Done when

1. `node autobuild/steps/tab3-checks.mjs needs TAB3S09b`: "TAB3S09b has what it needs (TAB7, TAB1S08c)".
2. `told tenant start,arm,touch,apply,watch …/tenant-guard.test.ts`: "37 stories passed for tenant", GS39 to GS43 among them. `told platform watch …`: "4 stories passed for platform".
3. `passed 15 …/tenant-watch.test.ts`: "57 tests passed". The file has the cases of watch.test.ts that a tenant can have, and:
   - the audit rows and outbox entries of each move, and none about a test for a confirmation or `stay`;
   - the platform failing and hanging, with and without a wanted return;
   - 179 and 181 minutes without a run;
   - the two reserved codes counted once, also when the first count failed;
   - a signal that ends in the middle.
   I planted 15 faults in the source by hand and each was found. That was before the change of `ctx.commit` described under Deviations; I did not repeat it.
4. "When a limit stops the old version":
   - `pnpm test packages/experiment-rules packages/experiments tools/kpi/test/experiment-rules.test.ts`: 771 passed.
   - KTB 6 `--gate`: "target met; 0 of 100,000 broken". `--plant all --gate`: "26 of 26 found".
   - `added-only`: "only lines added to 4 files since TAB3S07".
   - The cases in arm.test.ts, tenant-arm.test.ts and tenant-watch.test.ts, and the line in docs/DECISIONS.md, are there.
5. `pnpm test packages/server/test/isolation/jobs.test.ts`: 53 passed. A, B and C each hold a watched apply that is wanted back; the run of A takes back only A's.
6. `pnpm test:split packages/server/test/experiments`: 16 files, 513 passed.
7. `pnpm test packages/server/test/experiments packages/server-admin/test/experiments`: 37 files, 1,233 passed. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
8. `untouched`: "nothing changed under 11 paths of others".

The first full verify ended with exit 1. `TAB1 attack 6` in packages/server/test/isolation/experiments.test.ts found a fault of mine (second point under Deviations). I repaired it, stopped a second run because recheck.test.ts failed, and the third run is the one above.

Verdicts: none until TAB2 is merged. `tenantVerdictOfTest` answers null, so nothing is decided on figures yet; the tests use its seam.

Rule 14: nothing generic was needed, so nothing outside the repository was searched. Reused: the moves of TAB3S08b, `moveInputOf`, `recheckTests` and its report of an unknown kind, `withinDeadline`, `policyOf`, `tenantOff`. The look at a test and its moves went from the platform's `watch.ts` into `watch-input.ts` (`lookAtTest`, `WatchMoves`, `noteAfter`), and both homes ask it.

Deviations:
- **The confirmation is not free of an audit row.** The brief wants none. `docs/contracts/tenancy.md` 5.1 lets a tenant's rows be written by `commitChange` only, which always writes an audit row and an outbox entry. So one run confirms all its tests in one change, `experiments.confirm`, which names the tenant and a number. Nothing is written about a test, and a run that confirms nothing writes nothing.
- **The new steps do not use `ctx.commit`.** In a run that an event started, it records the job as done with the first change. My steps write in nearly every run, so a later step that failed was never tried again or told as failed. `commitIn` in tenant-watch.ts refuses a run that was cut off in the same way, without that record.
- Files changed beside "Owns", for wiring: `tenant-store.ts`, `tenant-apply.ts` and `tenant-applies.ts` (a note without a move, `commit` and `isIndexLater`, `returnTenantTest`), `steps/recheck.ts` (`reportUnknown` exported), the platform's `steps/watch.ts` (`watchedUntil`), and "26" for "24" in docs/ARCHITECTURE.md.
- Test files changed beside "Owns":
  - `recheck.test.ts` expects the audit row of the confirmation as well.
  - `job-context.ts` hands over a handle that `commitChange` takes, as the runner's is.
  - `faulty-db.ts` has the new fault `counts`.
  - `kinds.test.ts` and `tenant-tick.test.ts` have the new names.

Settled details:
- **Time.** `returns` begins nothing after 2 seconds, `watch` nothing after 3. The platform and the figures are waited for 2 seconds each. The job goes on a second later only while a test is left that was not looked at for half an hour, else a tenant with many tests would run for ever.
- **`returns` asks the platform nothing** before the last return is done. The index rows of its tests are written by `resend-index` of the same run.
- **A count that got lost.** The two codes are counted after the tenant's commit. The watch compares events and counts and tells later what is missing, once it is 10 minutes old; a blocked undo is looked for during 2 days. For those 2 days such a test costs one more question to the platform per run.
- **A failure of one test fails the run**, after all others were looked at, so the queue tries again and `jobs_failing` can tell staff. That holds too for a winner that a limit stops at the apply: it fails in every run until somebody acts.
- **An unknown kind** is reported and does not fail the run.
- **`watchTenantTest`** refuses an actor who is a person or a staff member: their moves would count as those of staff.
- **When `a` is refused and then the winner too**, only the touch of `a` is reported, as the brief says. The winner's own refusal is reported by the next act that is due to the winner.
- **Locks**, for the table of TAB3-common.md: a note of a tenant's watch (the test's row, then event and audit row); a return that is blocked (subject, row, record, event, audit row, as an undo); the confirmation (rows by id, `skip locked`). A test runs a note at once with an apply and with a stop.
- Five lines `TAB3S09b` in docs/DECISIONS.md. KTB 6 wrote its readings to `autobuild/kpi.json` and `docs/KPI_LOG.md`.

Flaky: packages/server-admin/test/experiments/tick.test.ts, "deletes 5,001 in two slices", failed once while I ran it beside packages/server/test/isolation/experiments.test.ts. My guess is that both purge old units of the platform; I did not look further. It passed three times alone and in both complete full runs.

For later steps:
- **TAB2**: the figures of a tenant's test go into the loop of packages/server/src/experiments/steps/watch.ts, where a comment marks the place, before `lookAtTenantTest`. A verdict that takes longer than 2 seconds leaves the tests of its kind unconfirmed in that run.
- **TAB3S10b**: `engine.worse` is counted once per event `worse`, `engine.undo_blocked` once per undo of the watch that was blocked, both for the winner. An undo blocked by a stop of staff is not counted. One blocked when a tenant lost the feature is told only if the feature is back within 2 days.
- **TAB3S11**: a tick of a tenant is `returnsStep()`, `recheckStep()`, `watchStep()`; each takes `{ forMs }`. The rule is judged in `Judge.act` of KTB 6 (rule 7).
- **TAB3S14**: `recheck` and `purge-units` still use `ctx.commit`. Runs by schedule are not affected. In a run that an event started, their `again` and a retry after their first change are skipped as done.
- **TAB3S16**: the new steps, `experiments.confirm` and the winner that stands in are not yet described in docs/ARCHITECTURE.md.

Skipped: none.
