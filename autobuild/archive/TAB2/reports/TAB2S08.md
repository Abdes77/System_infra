STATUS: DONE

# TAB2S08: Staff read the figures

New: `experiments.report` and `experiments.forecast` in the staff contract, their handlers in `packages/server-admin/src/procedures/experiments.ts`, two names in `READ_ONLY_PROCEDURES`, and `packages/server-admin/test/experiments/figures-procedures.test.ts` (19 cases, both homes). Tree check: `node autobuild/steps/tab2-checks.mjs tree TAB1S09 TAB7` printed `TAB1S09, TAB7 in the tree`.

## Done when

1. `node autobuild/steps/tab2-checks.mjs named "a tenant's figures are read in the tenant|a failing record answers nothing|a role without experiments.read|the forecast of a draft" packages/server-admin/test/experiments/figures-procedures.test.ts`: `19 tests passed, every asked name among them`. The other cases asked for are in the same file: a platform test and a tenant's test with figures, an ended test, a test without figures, a malformed id, and the planted mark. The mark, and two figures of the test, are looked for in every table of the schemas `platform` and `staff` and in every console line and error report.
2. `pnpm test packages/api-contract-admin packages/server-admin/test/experiments packages/server-admin/test/coverage.test.ts packages/server-admin/test/staff-roles`: `Test Files 25 passed (25)`, `Tests 899 passed (899)`. Together with the gate, `no-record-data`, `packages/server/test/experiments` and the isolation test of the jobs: `Test Files 44 passed (44)`, `Tests 1333 passed (1333)`. `pnpm test:split` with the new file, `tenant-report.test.ts` and `tenant-baseline.test.ts`: `Tests 56 passed (56)`.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. The full `pnpm verify` through `tab2-verify.sh` failed the first time on one test of another track (see `Flaky:`); the second run printed `VERIFY-END exit 0 in 1604 s`. No file outside this report changed between or after the two runs.
4. The lines this report needs stand below.

Verify: exit 0 in 1604 s

Flaky: `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff, and the long cutoffs differ from the short one (d)": timed out after 120 s in the first full run (the only failure of 64,374 tests, exit 1 after 1645 s). Alone: 1 run, 40 of 40 passed in 28 s. In the second full run it passed. It was not changed, and why it was slow was not looked into.

Rule 14: nothing generic, nothing searched outside. Reused: `lookInto`, `answered`, `refOf` and `existing` of TAB1's file, `storedReport`, `baselineOf`, `tenantBaselineOf`, `forecastOf`, and the test helpers of TAB1 and TAB2.

Deviations:
- The leads of a goal of measure `amount` are not whole minor units: they are averages per unit (for example 733.33), and rounding would show a small lead as none. The totals (`sum`) are whole. If TAB2S09 reads the brief's sentence as covering the leads too, the place to round is the handler `experimentsReport`.
- `experiments.report` answers two members more than the interface: `sources` (a number) and `currency` (of the winner goal when it is an amount, else null). Each figure is a `TotalRow` with `currency` (null where `sum` is no amount). The text of the brief asks for the number of sources and the currency, and its output type has no place for them.
- Report and totals come from one statement, by the new `reportAndFigures` and `tenantReportAndFigures`, not from `reportOf` and then `figuresOf`: a slice between two reads would show totals that do not fit the report.
- Changed outside "Owns" for this: `packages/server/src/experiments/{stored-figures,tenant-report,start-forecast,index}.ts` and `packages/server-admin/src/experiments/{report,index}.ts`. `startForecast` and the new `draftForecast` share one private function; what a start does and reports is the same as before.
- Added names in `contract.test.ts`, `gate.test.ts`, `no-record-data.test.ts` and `kinds.test.ts`. Added text in `docs/ARCHITECTURE.md` and four lines in `docs/DECISIONS.md`.

Skipped: none.

Settled details:
- `sources` counts the sources of the whole test, the engine's own (`units`) among them.
- A draft whose forecast cannot be worked out answers `VALIDATION` with the path: `kind unknown_kind`, or `goal.baseline figure` for a baseline the rules refuse. `now: null` would look like a started test. A report whose totals the rules refuse answers `VALIDATION` with the path of the figure, never its value.
- For a draft `stored` is always null; for every other state `now` is null, and `stored` is null when the start had no forecast.
- A tenant that does not exist is `NOT_FOUND` before any record is written, as `get` does. A tenant without `experiments.core` is still read.

For later steps:
- TAB2S09: `figuresOf` and `tenantFiguresOf` are used by software tests only; the procedures use `reportAndFigures` and `tenantReportAndFigures`. Whoever builds a `StoredFigures` by hand now needs `sources`.
- Every process that serves the staff API must register the kinds of test: the forecast of a draft of an unknown kind is refused. No product kind is registered yet.

Screen: The figures inside *One test*: what the test says now (verdict, winner, leads with their range, units, missing results, what it waits for, up to which day it is settled) and the totals per goal, stage and version, amounts in their currency, with the number of sources. Calls `experiments.report`.
Screen: The figures inside *One test*: how many days the test needs for a lead of 20 and of 50 percent, with a note when there is little history; for a draft worked out now, for a started test as stored at its start. Calls `experiments.forecast`.
