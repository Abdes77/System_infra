# Review of TINB4S11 (diff fed6c06836..0fef4cd106)

Verdict: the step holds. No MUST. Three SHOULD, all in documents, all repaired with added lines only.

**Not a fully blind review.** The step's diff contains part of the builder's report, so I saw those hunks before I wrote down my own findings. The whole report and the earlier review (30 December) were opened after them. Finding 3 comes from the builder's report and was then checked against the contract. This file replaces that earlier review, which stays in git at 069ba9b5d9.

## Findings

1. SHOULD, `docs/BUILD_REPORT.md`, "Reviews" of track TINB4: the list of reviews owed to Fable left out the last row of `autobuild/FABLE_OWED.TINB4.md` (merges of main c504fa1d67, ce3475a2dd, 44b7b2e62c). Added, with the merge of main ac70546ee: reviewed, but its report names no model and the file has no row for it.
2. SHOULD, same part, the line above the readings: "where two are given, the second is the gate's" is wrong for K4 (three readings, the third is the gate's), KINB13 (two sets of people) and KINB1 (six runs, all of TINB4S10). A clarifying paragraph added below it.
3. SHOULD, `docs/ARCHITECTURE.md`: the row of `inbox.leads.settings` in section 10 names `issues` in the answer of `get` and `set` together; the contract's `set` answers `{ settings, version }`. The builder had seen it and left it. A sentence added under the track's table of procedures.

The old wordings of 2 and 3 stay beside the corrections: the gate refuses a deleted line in these files against HEAD.

## Checked and right

- Readings: all 16 rows against `TINB4S10a.md`, `docs/KPI_LOG.md`, `autobuild/kpi.json` and `docs/acceptance/suites.json`. The misses (local `test:e2e`, KINB1, the times of verify, K1 and K2) are written as misses.
- GitHub run 52972691710, read with `gh api`: head 03f784fbbd, `success`. Counted again from the job logs: 174,976 passed, 92 skipped; browser parts 75, 109 and 91 passed. Since that commit only `docs/` and `autobuild/` changed.
- The two new suite rows (`test:e2e`, `test:pwa`) say what `suites.json` says.
- Architecture, how-to and runbook, compared with the code in part (list below): the nine procedures, the merge's steps, the fold, the job registration and account rules, the limits and times, the binding, the restore kinds, the columns the runbook names, migrations 3630 to 3639 and 3734.
- "Screens still open": the three rows of the spec and every `UI_DEFERRED` line of the step reports are there, none shortened.
- `THIRD_PARTY.md`: every lead file whose header names the source has its row.
- Reuse lines: 23 match the check's pattern (the builder's report still says 24, from before the correction of 30 December). The reused names I searched for (model turn, timeline, history, quote check, country pack, ZIP code, `mayWrite`, `hidesText`, storage limit, `notifyAll`, phone library) are used in the code; I did not trace every line.

## For the chain session

- Duplicate check: one second copy, already known and low (F-TINB4-S11-1, `packages/server/src/inbox/leads/same.ts`). I compared the names of top-level functions and constants of the lead files and five related files with the other packages, and looked closer at a few. A copy under another name would not show.
- `autobuild/FABLE_OWED.TINB4.md`: decide whether the merge of ac70546ee needs a row. TINB4S10a names further steps without one.

## Run after the edits

- The gate's commands for this step, taken from `autobuild/plan.json`: exit 0 each (contract test and `tools/checks/test`, the document checks, licences, the greps, 0 deleted lines, `verify.mjs --only typecheck`, `lint` and `check`).
- **Not run: the full `pnpm verify`.** `TINB4-common.md` section 1 says a reviewer never runs it, and GitHub's run takes its place. That run is older than the documents finished on 31 December and than my nine added lines.

## Not covered

- Read in part only: `merge.ts`, `job.ts`, `sweep.ts`, `api.ts`, `binding.ts`. Not read through: `write.ts`, `fields.ts`, the assessment rules, the reply engine, the track's tests.
- No KPI was measured again.

Changed: `docs/BUILD_REPORT.md` (6 lines added), `docs/ARCHITECTURE.md` (3 lines added). No protected path and no frozen contract file was changed.
