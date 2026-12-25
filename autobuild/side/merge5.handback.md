# T15I merge 5: T15D 3e9fce74e (with main dc560ea14) into 1cad41f53

Commit: e761fbe156df3235146e171328fc61718e12e612, parents 1cad41f53 and 3e9fce74e, not pushed.

Merge bases: e62ebe79c (T15D, merge 4) and daeda956e (T15K, our merge 1; main got it from T15K later). So "ours" is measured against both.

## Conflicts and how each was joined
- `autobuild/` run files: plan, state, SPEC, PLAN_REVIEW, steps T15I*, NEEDS.md, t15i-checks.mjs, side/, handoff/T15I, reports/T15I* equal HEAD. Kept too, because T15I wrote them: `reports/merge3.review.md`, `reports/record-store-list.finding.md`. Everything else under autobuild/ equals 3e9fce74e (T15D's and T15K's old steps, reports and specs go); `git diff 3e9fce74e -- autobuild/archive` is empty, no T15IS* file in an archive.
- FABLE_OWED, FINDINGS, DECISIONS, ARCHITECTURE, KPI_LOG, OPEN_QUESTIONS, THREAT_MODEL: main's text plus our lines (1 row; 9 rows; section T15I last; 3 `invoicing` rows; 3 readings; 1 section; none). The T15K rows of THREAT_MODEL are main's: they name `part-15.test.ts`.
- BUILD_REPORT, kpi.json, suites.json: theirs; `findings.mjs --report --write` had nothing to change.
- tenancy.md 1.4: main's sentence, plus our exception for `invoicing_payments`. New sha 307ad8d2..., merge line of d6e83e86... and 936b80cc... in DECISIONS (by record.mjs). A merge line carries no review path. permissions.md and the two system-importers files are ours (T15D did not change them).
- pnpm-lock.yaml: theirs, then installed: one entry more (`@erp/ledger`).
- features.ts, contract.test.ts, testing.ts, billing/support.ts, billing-stage/matrix.test.ts: main's order (finance.tax, lifecycle.auto_delete, finance.periods), then invoicing.core.
- Contract, schemas and procedures of `finance`, `audit.ts`: main's form whole. `isolation-inputs/finance.ts`: main's, with `withPack` exported again (our inputs import it).
- Isolation and matrix `part-15.test.ts`: main's (T15K's cases); T15D's cases are `part-15-documents.test.ts`. Our `part-15-tax.test.ts` was byte-equal to main's `part-15.test.ts` in both places and is gone.
- schema/tenant.ts, client-role.extras.json, tenant-tables: main's plus our two tables; 59 restore, 64 (66) keep, 2 counters, 5 transient, 8 guard (the test counts them from the manifest).
- `finance/procedures.test.ts` (merged without a conflict, wrongly: both had repaired it): OURS kept, not main's form. Main's skips `finance.periods.*`; ours checks their feature, grant and effect too.
- tools/seed: main's `fillRecords`; the seed hands it `seededTypes(...)`. Both sides' tests stand.

## Silent repairs (git showed no conflict)
1. `finance` had vanished from the contract object and the procedures object (both sides moved the line). Put back after `money`, as in main. Found by typecheck.
2. `tools/seed/inbox-demo.test.ts` (main's) filled every CRM type, also invoices: now the types the seed fills, and 0 expected for the three invoice types.
3. `invoicing/calculate.test.ts` looked for the list statement by its old text; main rewrote it. The limit on rows read is unchanged and holds.
4. `isolation/not-compared.test.ts` (main's new check) lists the functions that build a statement at run time: `document_guard` and `document_line_guard` (T15D's, migrations 1510/1515) added with the reason. FOR THE REVIEWER: I read both; no table name comes from a caller. By reading it is red on T15D's 3e9fce74e too (not run there), so T15D needs the same lines.
5. `packages/server/src/invoicing/events.ts`: a comment named the path of `store/write.ts`, which `records/test/owner/callers.test.ts` counts as taking `locked`. Comment reworded. Older than this merge (since T15IS08).
6. Question C15-1 of ours had the number of another question since merge 4: now C15I-1; the count in OPEN_QUESTIONS is 96.
7. FINDINGS: our two rows on the record store's lists say that main repaired them. The way round in `invoicing/rows.ts` (`FROM_LAST`) is untouched.
8. A REAL FAULT, found by the restore tests: main's rule KR3-21 (a settings row with a fixed key that a workspace restore takes away stays as a row of defaults with a raised version) did not know our `invoicing_settings`. Settings first saved after the restore point would have been gone, and after somebody saved them again at version 1 a stale save would have been accepted over them. Added to `EMPTY_FORMS` in `packages/server-admin/src/restore/versions.ts`; `swap-support.ts` lists the table and checks the empty row; `record-version.test.ts` has a new case through the real `setInvoicingSettings`. FOR THE REVIEWER. Invoices, lines, tax rows and payments are `guard` in the manifest and not replaced, so the rule does not touch them.

## Checks
typecheck, lint, check, frozen, `ab.mjs validate`: exit 0, all after the last change of code (validate has its old warning on the last step's kind). `frozen --reviewed` on the commit: one complaint, `T15Imerge4.review.md` does not exist yet.
Migrations: dev and test as they were before the merge took 9 platform files, a second run (test) 0; a copy of the old test database and one built from empty (220 files) have the same schema dump.
`pnpm seed` on dev: exit 0, no invoice rows made.

## Tests (vitest, at most 2 workers each)
Groups ran while repairs 2 to 5 and 8 were being made. Every red file was run again after its repair; the groups were not, except restore.

| Group | Passed | Red in the group, then |
|---|---|---|
| api-contract, config, country-packs, tax | 11,342 | none |
| tools/seed, intake | 2,727 | 1: repair 2, file green alone |
| server invoicing, finance, crm-* | 599 | 1: repair 3, file green alone |
| db | 4,395 | none |
| records (index-plan-statements in it) | 4,260, 4 skipped | 1: repair 5, file green alone |
| permissions | 20,179 | 1 TIME-OUT (5 s), `packages/permissions/test/service.test.ts`: alone 32 of 32 |
| server isolation | 4,059 | 1: repair 4, file green alone; 1 TIME-OUT, `isolation/formulas.test.ts` (T07D attack 8): alone 9 of 9 |
| server billing, billing-stage, packs, money, record-jobs | 771 | none |
| server procedures, permissions | 1,361 | none |
| server-admin restore, crm-upgrade | 168 | 5: repair 8; restore folder whole again: 170 of 170 |
| extra: server inbox, assistant-files, totals, jobs, background, usage-sweep, webhooks, request-path, csv, intake, import-schedules | 4,098 | none |
| extra: i18n, tools/checks, tools/kpi, tools/documents, client import-reasons, server-admin intake-profiles and jobs | 1,722, 3 skipped | none |

The skipped tests are skipped by the test files themselves; the merge adds no skip.

## Unproven
- Full `pnpm verify`, K1, K2, K3, all browser suites, split, legacy and replica variants: not run. `kpi:k1:selftest --whole` is owed since `part-15-invoicing.test.ts` exists. kpi.json holds main's readings.
- packages/server outside the groups above, most of server-admin, blocks, runtime, builder, ui and the apps: only typecheck, lint and check.
- The groups that ran before repair 8 were not run again on the final commit; the repair touches server-admin's restore and its tests only.

## Prepared patches, in order, on the merged tree (tried before repair 8, whose files no patch touches; scratch worktree, removed; at each conflict both sides were kept so the next could be tried)
All seven applied cleanly on 1cad41f53. Now three of seven conflict:
- 06: autobuild/FABLE_OWED.md (its row at the end of the file), tools/contract-frozen.json (hashes: record.mjs again)
- 07, 09: clean once 06's row is resolved
- 10: packages/server/test/billing-stage/matrix.test.ts (the list of reads)
- 13: packages/i18n/locales/en.json and ar-XB.json, i18n/src/init.ts, i18n/test/i18n.test.ts, packages/runtime/src/data/RuntimeDataProvider.tsx and index.ts
- 15, 12: clean
"Clean" is git's word: nothing was compiled or tested, and repair 1 shows what that can hide. T15IS12's brief says T15D's cases are in `part-15.test.ts`; they are in `part-15-documents.test.ts`.
