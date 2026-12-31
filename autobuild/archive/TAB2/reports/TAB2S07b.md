STATUS: DONE

# TAB2S07b: The tenant's tick, and the whole path in both homes

New: `packages/server/src/experiments/figures.ts` (`tenantFiguresStep`, `tickTenantTest`), `packages/server/test/experiments/tenant-figures-tick.test.ts` (21 cases), `packages/server-admin/test/experiments/whole-path.test.ts` (2 cases). Tree check: `node autobuild/steps/tab2-checks.mjs tree TAB1S08 TAB7` printed `TAB1S08, TAB7 in the tree`.

## Done when

1. `node autobuild/steps/tab2-checks.mjs named '<the seven names of the brief>' packages/server/test/experiments/tenant-figures-tick.test.ts packages/server/test/experiments/tenant-tick.test.ts`: `34 tests passed, every asked name among them`. `node autobuild/steps/tab2-checks.mjs named 'whole path on the platform|whole path in a tenant' packages/server-admin/test/experiments/whole-path.test.ts`: `2 tests passed, every asked name among them`.
2. `pnpm test packages/server/test/isolation/jobs.test.ts`: `Tests 53 passed (53)`. A, B and C hold a measured test under one id, with the same names of units, due units and a total. The entry fails unless only A's totals and verdict changed.
3. `pnpm test packages/server-admin/test/experiments packages/server/test/experiments packages/server-admin/test/fleet`: `Test Files 42 passed (42)`, `Tests 879 passed (879)`. `pnpm test:split packages/server/test/experiments`: `Test Files 15 passed (15)`, `Tests 349 passed (349)`.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. The full `pnpm verify` ran last through `tab2-verify.sh` and printed `VERIFY-END exit 0 in 1274 s`. No code changed after it; the commands of 2 and 3 and the whole path were run once more after it.
5. The lines this report needs stand below.

Verify: exit 0 in 1274 s

Repaired: none. The whole path ran through both homes without a change in a file of TAB2S03a to TAB2S07a. The only failure while it was written was in the test itself (its change returned no event).

Plan changes needed: none.

Rule 14: nothing generic, nothing searched outside. Reused: `dueTenantTests`, `measureTenantSlice`, `openTenantForVerdict`, `keepTenantVerdict`, `tenantReportOf`, `throttledReport`, `reportableError`, `codeOf`, and the test helpers of TAB1 and TAB2.

Deviations:
- A test whose slice failed is not only left out for the rest of the run: at the next run of the same process it comes after all others, until a slice of it succeeds or a day has passed. By the brief's order alone, one kind that never answers would use the 10 seconds of every hour, and no other test of the tenant would be measured.
- Tests of a kind the process does not know are not judged, and are reported as `kind_unknown`, as TAB2S07a does on the platform. The brief says "once per open test". Without the kind, `undecided` could be kept while units still wait.
- `again` also leaves out a test with a goal key that cannot be measured: its units stay due for ever.
- Changed outside "Owns": `kinds.test.ts` got the two new public names; `tenant-tick.test.ts` got the third step name, and its helper `context` moved unchanged into the new `packages/server/test/experiments/tick-context.ts`, which all three test files use. Added text in `docs/ARCHITECTURE.md` and `docs/RUNBOOK.md`, and four lines in `docs/DECISIONS.md`.

Skipped: none.

Settled details:
- `figures` is the last step of the job, after `purge-units`: it takes the longest. A slice starts only with 2 seconds of its 10 left, and its kind gets what is left.
- A slice or verdict that fails is reported and does not fail the job. The report names the code, and the kind when the error names one (an error of the database does not).
- "Once per test and day" is by the UTC day of the run and is remembered in the process.
- `tickTenantTest` also stops measuring after 10 seconds. A kind that fails there is reported and the report is still answered; an error of the database is thrown.
- The whole path uses the measured stand-in kinds under keys of its own, because `erp_test` is shared and a tick would measure other files' tests. Names of units are chosen so that the draw gives exactly the shares: the split check may call a true draw broken once in 10,000 times.

Known limits:
- What the process remembers is lost at a restart and is not shared. Then one kind that never answers can again take one run, and missing results can be told twice on a day.
- When the job goes on after one second, the verdicts are worked out in every run, so more often than the five minutes of F15. An event is still kept only when the verdict changed.
- `resend-index` (8 s at most) and `figures` (10 s) together can take 18 of the 20 seconds. If verdicts then do not fit, the run is cut and tried again.
- On the platform the units are seen by the clock of the database, so in the whole path all of them are seen on day 0; only the tenant's second 500 are seen on day 2. The platform's ticks there run the steps `due-units` and `verdicts` only, because the others would touch other files' tests.
- The types of the new tests in `packages/server/test` were checked once with a temporary tsconfig, before the last edit, which changed only waiting times and one list of texts in `tenant-figures-tick.test.ts`. `whole-path.test.ts` was in that check too.

For later steps:
- TAB3: `watch.ts` is not in the tree, so TAB3 makes the connection. The place in a tenant is the function `judge` in `packages/server/src/experiments/figures.ts`, right after `keepTenantVerdict`; the hourly step and `tickTenantTest` both pass it. On the platform it is in `verdictsStep` of `packages/server-admin/src/experiments/figures.ts`, right after `keepVerdict`. Both are marked by a comment with "The watch of track TAB3 comes here".
- TAB2S08: `tickTenantTest(db, actor, testId, now, { commit, signal })` refuses a person of the tenant (`ForbiddenError`) and does not check `experiments.core`: the caller does.
- TAB2S11: `figuresStep({ forMs })` is the step with another time for its slices; `tickContext(tenantId)` is a run of the job for a test.
- Every process that runs the tenants' jobs must register the kinds of the tenants' tests, or these are neither measured nor judged. No product kind is registered yet.
