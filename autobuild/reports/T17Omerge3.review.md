Verdict: approved. The merge lost nothing of either side in code, tests, contracts or decisions. No must. One should, to settle before T17O's pull request.

# T17O, merge of T15I at 37ba2e2da2 · Review

Read: merge commit d30908301b, parents 87d074e9f8 (T17O) and 37ba2e2da2 (T15I), merge base 79c123d8e2, with `git show --remerge-diff`; commit 963c6bc378; report `autobuild/reports/T17Omerge3.md`. Tree tested: 7f24aef93f.

Code changed: no

The merge changes one frozen file beyond what its sides had: `docs/contracts/tenancy.md` (clause 1.4). Its new text is the exact union of both sides.

## Found

### Must

None.

### Should

1. **T15I's 204 run files stay deleted on this branch, and git will keep them deleted.** The merge took them out (`autobuild/steps` 31, `reports` 49, `side` 123, `handoff` 1), while 37ba2e2da2 is now an ancestor. This is the same mechanism as the 52 files of TUI02 and TUI09 the report describes. If T15I reaches main with these files in place, as TUI02 and TUI09 did, the next merge of main leaves the unchanged ones out without a conflict, and T17O's pull request deletes them in main. Files T15I changes or moves later should show up as conflicts. Merging T15I again in a trial (`git merge-tree`) left all 204 absent. Neither `autobuild/HANDOVER_T17O.md:15` nor the report names this. Repair: a line in the hand-over; after the merge of main that brings T15I, run `git diff --name-only --diff-filter=D origin/main HEAD` and bring back what is not T17O's to delete.

### Notes

1. `autobuild/kpi.json` (K1) went back from "161 of 161" tenant tables (T17O's measurement) to "157 of 157" (T15I's). The merged tree has 163, so the file covers none of the four purchasing tables, nor `invoicing_payments` and `invoicing_settings`. The report says T15I's file was taken, not that the coverage figure fell. K1 must be measured anew before the track closes; until then it proves nothing for the new tables.
2. `docs/DECISIONS.md:17201` names `autobuild/reports/T15Imerge5.review.md`, which is not on this branch. It is a prose line, not a contract record line, so no check needs it. It is the only such dangling name found in docs, packages, tools, templates, `FINDINGS.md` and `FABLE_OWED.md`.
3. The report's "likely cause, not proven" for the seven contract lines can be replaced by "proven" (question 6 below).
4. `tools/test/count-baseline.json:159586` still has the title "65 restore ... seven guard", and the joined feature-key title is not in it either. The report says the file is out of date; T17OS21 must write it anew.

## The six questions

1. **Lost, doubled or changed: no.** 26 files were changed on both sides, the 17 conflict files among them. For the 21 that hold both sides, every line was counted against base, ours and theirs. The only differences are the intended joins: clause 1.4, two test titles, the key filters in `testing.ts` and `billing/support.ts`, one hash, two new lines in `DECISIONS.md`. The other five are one side's: `plan.json`, `state.json`, `SPEC.md`, `PLAN_REVIEW.md` ours, `kpi.json` T15I's. Every file changed on one side equals that side, except the 204 above. After 963c6bc378 no file of main 287ac68c80 is missing, and the 52 are identical to main's.
2. **The five tables stand rightly.**
   - `tenant-tables.ts:269-274`: all five `guard`. `schema/tenant.ts`: all five there.
   - `export-columns.ts`: all five, and the columns match the catalog (`export-delete.test.ts`, which the report did not run, passes).
   - `restore/versions.ts` rightly names none of them: it handles only tables of kind `restore`. `invoicing_settings` is there.
   - Client role: SELECT, INSERT, UPDATE without DELETE in the extras list, in the migrations and in clause 1.4.
   - Isolation: a row factory for each, and `isolation/tables.test.ts` passes. The retention code takes its document tables from the registry of typed tables, so the purchase documents are in it.
   - Counts follow from the lists: guard 7 + 4 + 1 = 12; restore 65 + 1 = 66; keep 74, or 69 without the five counted apart.
3. **Migrations are right.** T15I's 1520 and 1521 come before ours, 1700 to 1702. Neither side has a `create or replace function`: each new function is created once under its own name, so no body can have lost a change. `migrations.mjs`: ok, 274 files.
4. **Contract, decisions and manifest are true and complete.** All 54 hashes in `tools/contract-frozen.json` match the files. The merge line names the right two parents, and the check finds this merge. "Final build, track T17O" is the last heading. The eight T15I reviews kept are exactly those the contract record lines name. `invoicing.core` and `purchasing.orders` are described as off unless granted, are left out of the plan's features in both test helpers, and are named in no plan or migration.
5. **Nothing was weakened.** No test, check, limit or time changed beyond what a side already had. The changed counts are stricter or equal.
6. **Proven: the seven lines come from the shallow clone.** The three merges are in main on GitHub and absent from this clone, and their parents hold exactly the hashes named: 89546b93e1e9 (lines 3815 to 3819), 5185be201e52 (3845), 3dbfadef9975 (3870). The other two of the nine lines are the reviews of T17OS02 and T17OS03, which wait in `autobuild/reviews-pending`.

## Ran

- `npx vitest run`, three times under the lock, every test passed:
  - 15 files, 1,679 tests: `tenant-tables`, `packages/db/test/contract`, `isolation/part-17`, `isolation/not-compared`, records `registry` and `triggers`, api-contract `contract`, restore `guard-prints` and `record-version`.
  - 5 files, 1,165 tests: `isolation/tables`, `lifecycle/export`, `invoicing-payments-table`, `purchasing-guards`, `owner/callers`.
  - 3 files, 37 tests: `export-delete`, `restore/outside`, `restore/other-tenants`.
- The test setup starts `db:migrate` by itself; it applied 0 files each time.
- `frozen.mjs` exit 0; `frozen.mjs --reviewed` exit 1 with the nine lines of the report; `feature-keys`, `contract`, `migrations`, `markers` exit 0.
- Read-only questions to GitHub for question 6.

## Not checked

- T15I's code by itself, and whether the retained document copies should hold payments.
- The invoicing, billing, CRM template and permission matrix suites: the report's results were not repeated. `@erp/ledger`, new with T15I, is not linked in this worktree; nothing was installed.
- No full `pnpm verify`, browser suite or KPI. The approval is of the merge, not of a green full run.

Open: should 1 (T15I's run files must not be deleted in main by T17O's pull request)
