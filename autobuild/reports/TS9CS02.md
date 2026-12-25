STATUS: DONE

# TS9CS02 · TS9B merged: the later briefs against the merged code

Ten corrected copies and a corrected plan.json are in `autobuild/reports/TS9CS02-briefs/`. Nothing was built, merged or repaired. The one large finding: the merged record store refuses stored totals on a reporting handle, which makes TS9CS05b's outcome impossible as written; lifting that is now the first item of TS9CS05b, with its tests.

The comparison was made by reading the code. No test, suite or database command was run in this step. The counts of the matrix of TS9CS07 (80 screen cases, 45 answers, 33 and 9 spreadsheets) come from running the reference model `part-10b-oracle.ts` alone, in a scratch script.

## Done when

- Both archive folders exist. `ls -d autobuild/archive/TS9{A,B}/{plan.json,reports}` prints all four paths.
- The validation command of the brief (temporary folder) prints `"result": "valid", "steps": 13, "errors": []`, exit 0. Its warnings say that protected paths do not exist (the temporary folder holds only `autobuild/`) and that the last step is not of kind `accept` (so before this step too).
- Nothing outside `autobuild/reports/TS9CS02*` was changed. `git status --short` shows `?? autobuild/reports/TS9CS02-briefs/` and ` M autobuild/state.json`; the second is the orchestrator's and was there before this step began.
- Every corrected brief is under 140 lines: the longest is `TS9C-common.md` with 94.

## Plan changes needed:

Do not rewrite the briefs. Read `Open:`, then put the reviewed copies in place and replan: `for f in autobuild/reports/TS9CS02-briefs/*; do case $f in */plan.json) cp $f autobuild/;; *.md) cp $f autobuild/steps/;; esac; done; node autobuild/ab.mjs replan`

- TS9CS03: corrected: the rule of `readGroupBy` without a period (a `date` field is the date field), the names `measureStep`, `filterStep`, `groupStep` and `storedTypeIn`, the option `from` (`seams.from`), `settings/measure.ts`, the test helpers.
- TS9CS04: corrected: both keys are passed on already, only the line `unknownMembers: q.thenBy !== undefined` keeps `thenBy` live; two tests of TS9B use `thenBy` as their live example, not one, both in store-answer.test.ts; the generator is in oracle-support.ts (now under Owns); the first line of the slow oracle is parsed by the KPI tool; helper names; the limit of `test:rollups`.
- TS9CS05b: corrected: first item is the guard `!readsCopy(ctx)` in packages/records/src/store/index.ts, with `reporting-handle-live:` and the row ST-4 of docs/THREAT_MODEL.md; the stores come from `exportAccess` (a new optional argument); `TEST_FILES` of tools/db/replica.mjs; `stored-hidden:` also for a person who may export less than they read. plan.json: `docs/THREAT_MODEL.md` leaves the `protect` list of this step, its check of store-answer.test.ts also looks for `reporting-handle-live:` (review), and nothing else differs.
- TS9CS06: corrected: `platformDatabaseIds()` exists and is shared, `databasesOf` is private; what `asOf` means without a lag; the lists with TS9B's `totalsRollups`; the refusal in staff.test.ts is made from the contract.
- TS9CS07: corrected: the option `from`; the persons' rule is on an `email` field; which spreadsheets carry "Figures as of" (42 of 80, not only the 33 on the list of answers, see `Open:` 2); helper names; `kpi:k1` was over its limit once.
- TS9CS08: corrected: the list is `questions(state)` and the new shape goes last; what else counts to three (`answersReading`, `TARGETS`, the tests); when the tool says "not measured"; the exit code of k3-compare.mjs.
- TS9CS09: corrected: attacks 1 and 4 name `exportAccess`, its option and the lifted guard.
- TS9CS10: corrected: "not measured" needs a missing `erp_perf` and under 20 GB free, and then covers TS9B-KT3 and KT4 too.
- TS9CS11: no change.
- TS9CS12: corrected: `exportAccess` beside `storeDeps`; the section quotes the older sentences it replaces; the runbook says that report exports read the copy; the put-off screens belong to part 59.
- TS9C-common.md: corrected: section 1 (the put-off screens), section 2 items 4, 5, 6, 7 and 9 (`exportAccess`, the guard, the form of `detail`, the limits of today with TS9B's times, the policy of an export).

## Compared:

1. **TS9CS01 and TS9CS05a after the merge.** Both work as reported, with one change from main: a report export reads with the person's export access. `exportReport` builds its stores with `exportAccess(db, access, actor)` (packages/server/src/print/access.ts), not with `storeDeps`; `buildPrint` gets `exporting.policy`. `records.exportCsv` still copies `storeDeps` and names `action: 'export'`. packages/server/src/reporting-as-of.ts is unchanged. `TEST_FILES` in tools/db/replica.mjs holds export.replica.test.ts, then reporting.replica.test.ts. Corrected in the common file, 05b, 07, 09 and 12.
2. **`accessFor` and `storeDeps`.** One effective policy goes to both `storeDeps.policy` and `MemberAccess.policy`. `rollups` and `explainTotals` are in `storeDeps` only for a request (`fromRequest`) of a tenant with `totals.rollups`; `recipientAccess` and `printAccess` get neither. As the briefs assume.
3. **The decision in the store.** `totalsWithRollups` passes `groupKeys` with both groupings and `key, key2` to `answerFromRollup`; only `unknownMembers: q.thenBy !== undefined` keeps `thenBy` live. Members of `TotalsQuery`: `typeId, filter, groupBy, thenBy, measures, scope, exactCount, moneyCounts`, as TS9CS04 lists them; no caller found sends another one. `complete` is the line of `computedAt`. Computed fields: `storedTypeIn`.
4. **Contract wordings.** Each quoted sentence is there word for word: "A query with `thenBy` is always computed on the records." and "`computedAt` is at most 120 seconds ago" in docs/contracts/records.md §6.7, "Such an answer may be up to 120 seconds old." in docs/contracts/permissions.md §5.2; tenancy.md §4.1 defines `tx.asOf`. One other clause does not fit a copy that is behind (review): in records.md §6.7 a stored answer with `fresh` "holds every change committed before the call"; TS9CS05b adds the words for it. No clause names the guard of item 9.
5. **Plan job and helpers.** `planTenant(ctx, { from?, now?, configOf? })`; jobs `totals.plan`, `totals.sync`, `totals.check`; helpers in packages/server/test/background/totals-support.ts and packages/records/test/rollup/{support,store-support,oracle-support}.ts. Named in 03, 04 and 07.
6. **KPI tool.** `pnpm test:rollups` and `pnpm kpi:totals` with `--build --answers --exactness --clean --gate` and `TS9B_STEP` exist. Three shapes, in `questions(state)`; rollup B has `assignee` and `status` with `price`, so it can answer the fourth. Corrected in 08, 10 and the common file.
7. **Staff lists.** TS9B added `totalsRollups` beside `recordStorage` in the contract, the gate list, the inputs of no-record-data.test.ts and `READ_ONLY_PROCEDURES`. Corrected in 06.
8. **Suites.** Limits now: `kpi:k1` 240 s, `kpi:k2` 100 s, `test:legacy` 225 s (the common file said 250), `check:selftest` 70 s (said 60), `test:rollups` 160 s, `test:replica` 120 s. TS9B's times: `kpi:k1` 182 to 249 s, `kpi:k2` 56 to 94 s, `test:legacy` 305 to 399 s, `check:selftest` 43 to 48 s, `test:rollups` 105.9 s; `test:replica` 20 s (TS9CS05a).
9. **A store on a reporting handle.** Not as TS9CS05b assumed. packages/records/src/store/index.ts takes `totalsWithRollups` only when `deps.rollups === true && !readsCopy(ctx)`: a repair of TS9B's merge, pinned by `reporting-handle-live:`, because `computedAt` would be `now()` on a copy that is behind. With it `stored-export:` ("Data as of" beside "Figures as of") and `replica-two-keys:` cannot pass. TS9CS05b limits `computedAt` by `tx.asOf`, which removes the reason, so lifting the guard is its first item, tested by `reporting-handle-live:` (new content) and `computed-at-copy:`. The rest read sound: on such a handle the kept readiness and the totals memory are neither read nor filled, a stored answer never involves a computed field, and a transaction that fell back to the database itself has `tx.asOf` too (its start). Whether TS9B's statements run on a real standby is not known from reading; `replica-two-keys:` proves it.

## Open:

1. TS9CS05b says "do not change the expectations of TS9B's tests"; the corrected copy makes one exception, `reporting-handle-live:`. Its old expectation and Q32.56 (stored totals in an export on the copy) exclude each other. The tag stays and proves what is still live there. Proposal: accept the exception; TS9CS09 (attack 4) checks it again.
2. TS9CS07 said that "Figures as of" is in no spreadsheet outside the list of screen answers. That is wrong for 9 cases: with a hidden measure, `report.table`, `report.pivot` and `report.chart` still ask the store (the table for its own count, the other two for the groups with a count nobody sees, `keysOnly` in packages/server/src/print/load.ts), so the file read a stored total and says so. The copy asserts 42 of 80 (33 + 9). The requirement is unchanged (the row stands exactly where a stored total was read); the count was derived from the code and the model, not from a run. Proposal: accept; the step's own run decides.
3. `test:legacy` was over its limit before this track (305 to 399 s against 225 s now). TS9CS11 will most likely end on the limit and take its "Over its limit" way, which its gate allows. Proposal: no change; raising a limit belongs to the keeper.
4. Older sentences stay false until TS9CS12, which may only add lines: docs/ARCHITECTURE.md, section "Stored totals in the record store (track TS9B)" (`thenBy` computed live, a store on a reporting handle live), and docs/RUNBOOK.md, "Reporting copy" ("The CSV export only", untrue since TS9CS05a). Proposal: as corrected in TS9CS12, the new sections quote and replace them.
5. K1 and K2 in autobuild/kpi.json are main's readings, without this track's tests. TS9CS07 measures both again. No change needed.
6. No fault of the merged product code was found that needs a repair of its own.

Deviations: none. `docs/DECISIONS.md` got no line, because this step may change nothing outside its report files; the choices are above. Rule 14 did not apply: nothing was built.

Skipped: none.
