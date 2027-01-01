# TIMPSS09b · Load and report, from outside

## Outcome

A person starts a load, follows it and gets its report through the API; every attack case and the matrix hold against it; every row of every fixture file is accounted for.

## Read

- autobuild/steps/_common.md, "The procedures, exactly"; autobuild/SPEC.md, the lines Q40.140, Q40.142, Q40.145 and KIMP1b; the design 4.3, 6; reports/TIMPSS08a.review.md ("What S09b must know"), TIMPSS09.review.md, TIMPSS08.review.md ("S09b"), reports/TIMPSS05.md, TIMPSS08a.md, TIMPSS08.md, TIMPSS09.md
- packages/server/src/procedures/intake/preview.ts, index.ts; packages/api-contract/src/contract/intake/preview.ts, index.ts; packages/intake-files/test/fixtures; packages/server/test/isolation/intake-cases/load.ts, report.ts

## Owns

- packages/api-contract/src/contract/intake/load.ts and report.ts, packages/server/src/procedures/intake/load.ts and report.ts (new); lines in both index.ts, packages/server/src/assistant/rules/intake.ts, test/isolation-inputs/intake.ts, test/billing-stage/matrix.test.ts; docs/ARCHITECTURE.md, only the rows of `load.*` and `report.*` in section 10 (`packages/api-contract/test/contract.test.ts` is red without them)
- packages/server/test/intake/load-procedures.test.ts, report.test.ts (new); isolation/intake-cases/ready/load.json (`load:2, 4, 5, 6, 16, 17, 18`), ready/report.json (`report:14`); packages/permissions/test/matrix/part-40-load-ready/load.json (`["load"]`) (all new)

## Do not change

- The cases and the oracle. The files of S08b, S08a, S09 and S08: a fault there is `Needs a run first` (`_common.md`), with the case that shows it.

## Interfaces

- Thin handlers over `startLoad`, `runShown` (`report.get`: the stored counts through the rights of now; `reportOf` only makes the counts and filters nothing) and `skippedPage`; the errors mapped as the other intake procedures do, but `UnconfirmedError` is caught before `answered`, which drops its names (`missing`). They travel as optional data of an error that `load.start` alone declares in `load.ts` (the `reason` stays readable where every other `CONFLICT` has it); the shared error data and frozen clauses stay as they are. They are the source's own names: never in a log, an audit entry or an event. `load.start` goes through `changing`: `startLoad` itself refuses the support session only. `report.get` answers its run and totals through the filter of S09 (rights of now), with a test of a field hidden after the load. `report.skipped` hands out mass data: assistant class `never`.

## Done when

- `pnpm test packages/server/test/intake/load-procedures.test.ts packages/server/test/intake/report.test.ts` passes: each refusal of `load.start` as the API answers it, with the names in the two `confirm_…` answers; KIMP1b over **every** file of the fixtures, the four sums exact per table; more than 100 refused rows, each with its reason; a role that may create but not read loads new rows;
  the skipped file corrected, sent again and loaded: its rows are records once, the others `unchanged`
- `node autobuild/steps/timps-gate.mjs cases preview:7 preview:13 preview:16 load:2 load:4 load:5 load:6 load:16 load:17 load:18 report:14` and `… matrix preview load` pass
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/assistant packages/server/test/billing-stage packages/api-contract` passes; `node tools/checks/quota-sites.mjs` passes
- typecheck, lint and check pass; `… owns TIMPSS09b` passes
- **This step holds the full run of S08b to S09b**: report first, then `node autobuild/steps/timps-gate.mjs run-verify TIMPSS09b --detach`, and end
- Reviewer's faults, each red: `ownProject` left out in `report.skipped`; `changing` left out in `load.start`; a refusal answered as `INTERNAL`; a name missing in `confirm_columns`. A reviewer never runs the full verify; a changed code file asks for the two lines of `_common.md`, Reviews

## Out of scope

- The page (track TIMPSB); undo's use of the notices.
