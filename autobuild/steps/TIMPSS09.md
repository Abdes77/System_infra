# TIMPSS09 · What a load tells: sums, skipped rows, notices

## Outcome

The parts that account for a load stand and are tested on real imports before the job calls them: the sums read back, the file of skipped rows, and the notices.

## Read

- autobuild/steps/_common.md; autobuild/SPEC.md, the lines Q40.140, Q40.141; the design 4.4 "Notices", 5.4 on `verify`, 5.5; reports/TIMPSS07.md, TIMPSS08b.md, TIMPSS05.review.md ("The points the builder left")
- packages/server/src/procedures/csv.ts (`csvLine`), csv-import.ts (`neutralise`); notifications/kinds.ts, notifications/locales/en.json; docs/HOWTO.md "How to add a notification kind"

## Owns

- packages/server/src/intake/report.ts, packages/server/test/intake/report-parts.test.ts (new)
- packages/server/src/procedures/intake/projects.ts, packages/server/src/intake/preview-read.ts (the filter below, shared), packages/server/test/intake/run-hidden.test.ts (new)
- packages/server/src/notifications/kinds.ts, notifications/locales/en.json; the tests under packages/server/test/notifications/ that list the kinds

## Do not change

- procedures/csv.ts; settle.ts; store.ts (S08b owns it in this run); the contract (S09b).

## Interfaces

- `verifySlice(…)`: reads the written records with `getMany` **as the person**, in slices with its place in the cursor, for each money field's sum per currency (`totals.written`). A record or field the person cannot read makes it null, never a smaller number that looks right.
- `reportOf(…)`: the run's counts, `noHome`, totals. For each table `rows = created + updated + unchanged + skipped`.
- `skippedPage(…)`: at most 5,000 rows: the original columns and `erp_import_problem` with the codes; every cell **and header** through `neutralise`, the file through `csvLine`.
- **`rows_gone`, the rule**: staging belongs to run R when no later run of kind preview, load or collect of the project has begun (`started_at` set, however it ended), every table of the load is `ready`, and its rows are there. Else `rows_gone`.
- `loadNotice(run)`: kinds `intake.finished` and `intake.failed` as 4.4 (inbox on, e-mail and push off, `dedupeKey` `intake:<runId>`), for the commit that ends the run; the texts serve undo too. No `intake.*` kind is there yet: you make both, unless TIMPS2 came into the tree and did. A load the person cancelled tells nobody.
- **What a run may say is decided with the rights of now** (found and reproduced in S05's review). `runs.get`, `runs.cancel`, `projects.get` and `projects.update` answer `run.counts` as stored, so they name the fields and the sums of a field or a type hidden since the run. That becomes a leak of stored values as soon as `totals[].written` is filled. Filter every such answer as `readPreview` does (`showsOf`, `shownObjects`), by one function they all use and S09b's `report.get` will use too; `totals` and `clears` both, for each kind of run. What is hidden is left out, not set to 0. A run whose plan is gone shows no field.

## Done when

- `pnpm test packages/server/test/intake/run-hidden.test.ts packages/server/test/isolation/procedures.test.ts` passes: for each of the four procedures, a field hidden after the run, the whole type taken away after it, a run with `written` filled, and a person who lost nothing still sees all; the existing tests of the projects' procedures stay green
- `pnpm test packages/server/test/intake/report-parts.test.ts packages/server/test/notifications packages/i18n` passes, on rows written by `handOver`, T06C's real job and `settleImport`: money in two currencies; a field hidden before the reading; cells and headers that begin with a formula sign; two pages;
  `rows_gone` four times: a newer preview cancelled half way, a new collect, a removed file, the sweep; one notice also when the commit is tried again
- typecheck, lint and check pass; `node autobuild/steps/timps-gate.mjs owns TIMPSS09` passes
- Reviewer's faults, each red: `runs.get` answers the stored counts; the header not neutralised; the sums read with a system store; a row in no count; the notice in a commit of its own; the cancelled newer preview not seen. A reviewer never runs the full verify

## Out of scope

- The full verify: S09b's run covers this step. The procedures and the fixture files (S09b).
