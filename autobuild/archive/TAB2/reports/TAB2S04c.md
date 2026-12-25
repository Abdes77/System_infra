STATUS: DONE

# TAB2S04c: The verdict, kept as an event, and the report

New: `packages/server/src/experiments/stored-figures.ts` (what both homes share), `packages/server/src/experiments/tenant-report.ts`, `packages/server-admin/src/experiments/report.ts`, and the tests `packages/server-admin/test/experiments/report.test.ts`, `packages/server/test/experiments/{tenant-report.test.ts,report-cases.ts,report-as-verdict.ts}`. Both figure homes have every member of `FiguresHome`, and both story files tell the group `verdict`. No migration. Tree check: `node autobuild/steps/tab2-checks.mjs tree TAB1S07 TAB7` printed `TAB1S07, TAB7 in the tree`.

## Done when

1. `node autobuild/steps/tab2-checks.mjs named 'platform FS11..17: |tenant FS11..17: |an ended test stands still|nextMove takes the report as a verdict' packages/server-admin/test/experiments packages/server/test/experiments` printed `tab2-checks: 673 tests passed, every asked name among them`.
   `node autobuild/steps/tab2-checks.mjs types packages/server/test/experiments/report-as-verdict.ts` printed `the types of packages/server/test/experiments/report-as-verdict.ts hold`.
2. `report.test.ts` (25 cases) and `tenant-report.test.ts` (30 cases). The 25 cases of `report-cases.ts` run in both: every item of the brief's list, plus a refused figure, a process that dies between two events, a clock that is behind and `openForVerdict`. The tenant file adds the audit and outbox rows, a refused person, B's test through A's `TenantDb` (`not_found`, in the same database and in the furthest), and a check that every statement names the tenant.
   - After `purgeUnits`: the tenant's case runs `purgeTenantUnits`. The platform's case deletes the units of its own test, because the step `purge-units` would take the units of other files' tests in the shared database.
   - 16 faults were planted one at a time, among them no lock and `for share` on the platform; each made at least one case fail.
   - `pnpm test:split packages/server/test/experiments packages/server-admin/test/experiments/report.test.ts`: `Test Files 15 passed (15)`, `Tests 352 passed (352)`.
3. `pnpm test packages/server-admin/test/experiments packages/server/test/experiments`: `Test Files 26 passed (26)`, `Tests 673 passed (673)`.
4. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.

Verify: exit 0 in 1539 s

**100,000 units of one test:** `explain analyze` on the local database: 79 ms for the units part of a reading, 132 ms for the nine sizes 200 to 51,200. Both use the primary key, so no index was added. The case in both files asserts that the whole call stays under a second.

Rule 14: nothing generic, nothing searched outside. Reused: reading.ts, `sizesToKeep`, `measuredKinds`, `badGoalKeys`, `oldUnitsBefore`, the test reads of both stores, `mustBeAllowed`, `throttledReport` with `reportableError`.

Deviations:
- `stored-figures.ts` is not under "Owns". It holds what both homes share, so that report.ts and tenant-report.ts hold only SQL and the change.
- `reading.ts` (TAB2S04a): a lead of a version without any unit to compare is left out of `leads`. The rules answer a lead of 0 with 0 units, and the brief asks for empty `leads`. The four members of a verdict event are now `verdictDetail`, which `closingDetail` uses too.
- The numbers of a reading come as `jsonb` in the one statement, so the driver's `JSON.parse` turns a `numeric` into a number, not a line of ours.
- `packages/server/test/experiments/planted-tests.ts` got `changeTenantTest`, `droppedRow`, `tenantEvents`; the list of public names in `kinds.test.ts` got the ten new ones.

Skipped: none.

Settled details:
- The tenant twin of `openForVerdict` is `openTenantForVerdict(db, now)`. Both answer in the order of the ids.
- An ended test whose results are handed in and that has no `figures_closed` is worked out from its totals, not taken from its newest `verdict` event: the totals can be newer than that event, and the report would change when the tick closes the figures. This departs from the letter of the figures file, which names the event for every such test.
- A test whose units the engine measures and that ended over 30 days ago is not closed any more: its units may be half deleted.
- An event is never dated before the newest kept verdict. "The newest verdict before the end" includes one of the same moment as the end.
- A size whose first units cannot be read in full (a visitor stopped counting in between) is kept at a later call.
- An ended test gets no new split counts: they could change its verdict after the end.
- A kept verdict of a platform test writes no `platform.staff_audit` row. Design 7.4 asks for one for writes of the watch; I read that as moves. The reviewer may see it otherwise.
- The outbox entry is `experiments.verdict` with `{ testId, verdict, winner }`.
- A refused figure is `invalid` with the issue `{ path, code: 'figure' }`, for example `stages[0].totals.b.squares`.

For later steps:
- TAB3, for `nextMove`: `reportOf(testId, { now })` or `tenantReportOf(db, testId, now)` gives `drop`, `leadsDiffer` and `days` directly; `verdictOfReport` in `packages/server/test/experiments/report-as-verdict.ts` shows the `Verdict` built without a cast. `days` counts from the start, while watching from `watch_from`; `nextMove` itself takes `now` and `since`, not `days`.
- TAB3: `report.drop` names only versions without `droppedAt`. A drop must set `droppedAt` in the row, or the version is named again. The next `keepVerdict` then keeps the new verdict.
- TAB3: a report between two ticks knows a broken split only once the split counts are kept, so call `keepVerdict` before `reportOf`.
- TAB2S07a, TAB2S07b, TAB2S08: the process that asks must have the test's kind registered. Without it F8 treats the results as handed in, `complete` holds as soon as intake is over, and `keepVerdict` would keep `undecided` while units still wait.
- Never call `keepVerdict` inside a transaction that holds the test's row (a move, or `putPlatformTotals`): it takes the row on a connection of its own and would wait for its caller. The same holds for `keepTenantVerdict` inside a change.
- `keepVerdict` works everything out at each call; the five minutes and "only when something changed" of F15 belong to the tick.
- TAB2S07a: `reading.tooManyMissing` and `reading.missing` are what the alert needs.
