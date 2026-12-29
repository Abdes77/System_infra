STATUS: DONE

# TAB2S07a: The platform's tick: due units, verdicts, and the alert

New: `packages/server-admin/src/experiments/figures.ts` and `packages/server-admin/test/experiments/figures.test.ts` (26 cases). Tree check: `node autobuild/steps/tab2-checks.mjs tree TAB1S08 TAB7` printed `TAB1S08, TAB7 in the tree`.

## Done when

1. `node autobuild/steps/tab2-checks.mjs named '<the nine names of the brief>' packages/server-admin/test/experiments/figures.test.ts` printed `tab2-checks: 26 tests passed, every asked name among them`. Also in that file:
   - two ticks at once, through the lease of the part and without it;
   - the end of `min_days` without a new total gives the verdict;
   - an ended test leaves `seen`;
   - the alert opens at 2.1 %, not at 2 %, and resolves.
2. `pnpm test packages/server-admin/test/experiments packages/server-admin/test/fleet`: `Test Files 26 passed (26)`, `Tests 528 passed (528)`. `packages/server/test/experiments` passed as well.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. The full `pnpm verify` ran last through `tab2-verify.sh` and printed `VERIFY-END exit 0 in 1254 s`.

Verify: exit 0 in 1254 s

Rule 14: nothing generic, nothing searched outside. Reused: `dueTests`, `measurePlatformSlice`, `openForVerdict`, `keepVerdict`, `duePass`, `updateCursor`, `reportFailure`, `defineAlertRule`, and the rules of reading.ts.

Deviations:
- A test whose slice failed is left out for five minutes, not only for the rest of the tick (cursor `<prefix>.experiments.due-units`). It stays at the head of `dueTests`, so in the 12 seconds of the cron route one kind that never answers would use up every tick, and the verdicts and the parts after them would never run.
- A slice that moved no unit puts its test into `except`, also when units were asked for. They are locked by another call, and the step would ask the kind again until the budget is gone.
- The verdict step leaves out tests of a kind the process does not know and reports `kind_unknown`. Without the kind, `undecided` would be kept while units still wait (TAB2S04c named this). The alert names only tests of kinds with `measure`.
- For the totals `seen` holds the newest `updated_at` and also the sum of all of them. `updated_at` is the start of the transaction, so one that began earlier and was committed later leaves the newest unchanged.
- `packages/server/src/experiments/reading.ts` is not under "Owns". It got `missingResults` (the 2 % of F14, now used by the reading and the alert) and `verdictMarks` (the other values of F15), so that neither rule stands twice. Both are exported, and the list of public names in `kinds.test.ts` got them.
- Added lines also in `docs/ARCHITECTURE.md`, `docs/RUNBOOK.md` (what the alert means) and four lines in `docs/DECISIONS.md`.
- Changed existing tests: the two step names in `tick.test.ts`; in `alert-rules.test.ts` the new rule in the list and 6 instead of 5 evaluated rules; the new rule in `text.test.ts`.

Skipped: none.

Settled details:
- `units` of `due-units` counts the units that were settled or postponed; `units` of `verdicts` counts the tests that were worked out.
- The position of a verdict pass is written after every 25 verdicts, when the budget ends and at the end. A tick killed in between works at most 25 tests out again, which keeps nothing twice.
- A test whose `keepVerdict` throws keeps its old entry in `seen`, so the next pass tries it again. A figure the rules refuse is not tried again until something changes.
- `percent` in the alert is rounded up to one decimal, so it never says 2.
- The text of the alert says "visitors or customers"; its subject id is null and the test stands in `params`.

Known limits:
- The five minutes of rest are per test. If ten or more tests of one kind hang at the same time, they can still use up most ticks of the cron route. The worker's tick has 20 seconds.
- F15 does not name the number of units drawn. A broken split without any new total is therefore noticed with the next whole day at the latest, not within five minutes.

For later steps:
- TAB3: after a tick the verdict of a test is its newest `verdict` event, or `reportOf(testId, { now })`, which works it out now. The place for the watch is in `verdictsStep`, right after `await keepVerdict(test.id, now)`, marked by a comment. It is reached only for a test where a value of F15 changed, and for one that ended; a watch that must run at every tick needs its own step in `PLATFORM_TICK_STEPS`.
- Every process that runs the fleet tick (the staff worker and the admin cron route) must register the kinds of the platform's tests, or their tests are neither measured nor judged. No product kind is registered yet.
- TAB2S07b: `missingResults(goal, totals)` answers `{ missing, settled, tooMany }` for the tenant's report of missing results; `reading.tooManyMissing` of `keepTenantVerdict` says the same.
- A test file that runs these steps on the shared database needs kinds of its own; the steps then leave the tests of other files alone.
