STATUS: DONE

# TIMPSS09: What a load tells: sums, skipped rows, notices

`packages/server/src/intake/report.ts` is new (`verifySlice`, `reportOf`, `loadNotice`, `skippedPage`). `intake/preview-read.ts` has `runShown` and `runsShown`, the one function through which `runs.get`, `runs.cancel`, `projects.get` and `projects.update` answer runs. The kinds `intake.finished` and `intake.failed` are new; TIMPS2 had not made them.

## Done when

**1. What a run may say.** `pnpm test packages/server/test/intake/run-hidden.test.ts packages/server/test/isolation/procedures.test.ts`, run together with `projects.test.ts`, `preview-procedures.test.ts`, `preview.test.ts` (all in `test/intake`) and `test/isolation/intake.test.ts`: `Test Files 6 passed (6)`, `Tests 744 passed (744)`. For each of the four procedures, for a real preview and for a load with `written` filled: nothing lost, a field hidden after it, the whole type taken away. Also: only the right to create left, a load without its copy of the plan, a preview after the plan changed. The load of this file is made with `addRun` and its `written` is a made-up number; the sums of real loads are in the next file.

**2. The parts.** `pnpm test packages/server/test/intake/report-parts.test.ts packages/server/test/notifications packages/i18n`: `Test Files 13 passed (13)`, `Tests 210 passed (210)`. Rows come from the real preview, `startLoad`, `handOver`, T06C's real job and `settleImport`; the test stands in for the turns of `intake.load`, which does not exist yet.

| Item | Test in `report-parts.test.ts` |
| --- | --- |
| Two currencies; every row in one count; a refused row, a duplicate, an update; the same file again | "has every row in one count and the sums of two currencies …" |
| A row the load did not come to | "keeps what has no home, and counts a row …" |
| A field hidden, the type or one record not readable, a record deleted | "are what the records hold now, or null …" |
| Slices, and a field hidden between two of them | "go on from the cursor slice by slice …" |
| Cells and headers with a formula sign | "holds the cells and headers of the source …" |
| Two pages (5,003 rows, the real limit) | "has 5,000 rows a page …" |
| `rows_gone`: newer preview cancelled half way, new collect, removed file, sweep | the four tests of "rows that are another run's by now" |
| One notice, also when the commit is tried again | "is written with the end and only with it …" |

**3. Checks.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `node autobuild/steps/timps-gate.mjs owns TIMPSS09`: `timps-gate owns: ok`, exit 0. The full verify was not run (out of scope).

**More than asked.** `pnpm test packages/server/test/intake`: `Test Files 134 passed (134)`, `Tests 7570 passed (7570)`.

**Faults.** 13 planted one at a time and removed; each turned at least one test red. Of the brief's six, five as named: `runs.get` answers the stored counts (7 red), the header not neutralised (1), a row in no count (1), the notice in a commit of its own (1), the cancelled newer preview not seen (1). The sixth, the sums read with a system store, I did not plant literally but as its two effects: an unreadable record ignored (1), a hidden field read (2). My own: a preview that never began counted as begun, half swept rows not seen, no `dedupeKey`, a record counted twice, `written` shown to who may only create, a preview named by a later plan.

## What the next steps call

- **S08**: `verifySlice({ db, access }, { runId, plan }, cursor, { clock, sliceMs })` gives `{ cursor, done }`; start with null. `access` must be read anew for every slice. Keep its cursor in the run's cursor under `VERIFY` (`verifyCursorOf` reads it), beside `LOAD_MARK` and `ENDING`.
- **S08**: `reportOf(tx, { projectId, runId, plan }, cursor)` **makes** the counts (`plan` is the run's copy). Write them into `counts` before `moveRun` in the last commit, which only adds to them. It keeps `noHome`. For an end without the phase `verify` hand in null: `written` is null then. The sums of the source come from the preview before the load.
- **S08**: `loadNotice(tx, run)` in the same `apply`, with the run `moveRun` **answers**: a cancel wins there, and then nobody is told.
- **S08**: a row that `prepareBatch` skips must get `result = 'skipped'` and its reason, else it is counted as `not_reached`.
- **S09b**: `report.get` is `runShown(t, await ownRun(…))`, not `reportOf`: the run's counts through the filter. `report.skipped` is `skippedPage(t.db, t.user.id, input)`; it asks `ownRun` itself, so the planted fault "`ownProject` left out" has to go in there.
- **S09b**: a page is a whole file of one table. A load with skipped rows in two tables has at least two pages.
- **TIMPSB**: the two kinds have no `link` yet, because there is no page to lead to.

Outside Owns: packages/server/src/intake/preview.ts, the word `export` before `moneyOf`, so that the sums read back are of the same fields as those of the source.
Outside Owns: docs/DECISIONS.md, five lines for the choices under "Deviations".

Deviations:
- An older preview names no field in the four procedures once the plan has changed ("a run whose plan is gone shows no field"). `preview.get` still shows it by the plan of now, as before.
- `written` is null, and `source` stays, for a type the person may still create but no more read.
- `written` holds what this load wrote. Rows that were unchanged or skipped are not in it, so it can be smaller than `source` without anything being wrong.
- A page of the file has its own header and one table, and also ends at 5 MB of cells. A column `erp_import_problem` already in the file is not repeated.
- `skippedPage` answers `rows_gone` for a run that is not a load.

Limits:
- The filter knows types and fields, as the brief asks. If the person loses the right to read only **some records** of a type after the load, the stored sum still counts them.

Skipped: none; no live check belongs to this step.

Existing code (rule 14): nothing searched and no dependency added; the CSV format is the platform's own (`csvLine`, `neutralise`). Reused as well: `getMany`, `notify`, `ownRun`, `targetsFor`, `showsOf`, the cursor of `preview.get`.
