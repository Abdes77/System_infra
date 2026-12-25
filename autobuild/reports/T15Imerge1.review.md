Approved: merge 0c71904f8 (merge point 1 of T15I, T15K at daeda956e with T14K) keeps both sides; no fault found, no changes needed.

This judges the merge only, not what each side did on its own. No brief exists for it; the rules are `autobuild/steps/NEEDS.md`, "Merge n, in exact commands".

## What was checked, and how

- **Files that one side changed, and files both changed.** A script compared the trees of the merge, its parents and each of the two merge bases. A file that only one side changed is that side's file in the merge. The exceptions are the files the merge rule removes: T15K's briefs, its check script and its failed patch. For files both changed, every line either side added was counted in the merge.
  - `docs/DECISIONS.md` and `docs/ARCHITECTURE.md`: 0 lines lost, 0 added against the older base. Repeated lines number the same in both parents and the merge. No conflict marker is left.
  - Code and tests: the only differences are the lines a merge must rewrite (counts, titles, a comma or `&&`).
  - `git merge-tree` run again on the parents: outside the 18 conflicted files and the removed files, the merge is what git makes by itself.
  - `docs/THREAT_MODEL.md` was changed by T15K's side only and is its file.
  - `autobuild/PLAN_REVIEW.md`, `SPEC.md`, `plan.json`, `state.json` are T15I's; `kpi.json` was T15K's, as the rule says.
  - `autobuild/CHAIN_C.md` is T15I's. The one log entry of T15K's copy that is not in it was already in the history of T15I's side, which later rewrote the file.
- **Schema.** The five table blocks of `packages/db/src/schema/tenant.ts` were read against migrations 1420, 1500, 1501, 1502 and 1521: columns, keys, checks and indexes agree. `tenant-tables.ts` holds 57 restore, 39 keep, 2 counter, 2 transient and 1 guard, 101 in all; both local databases have 101 tenant tables.
- **Grants.** The five lines of `client-role.extras.json` against the migrations and the real grants in `erp_dev` and `erp_test`: `country_pack_entities` has no DELETE, `tax_vat_checks` has SELECT and INSERT only, the other three have all four. Row-level security is forced and the `tenant_isolation` policy is there on all five.
- **Migration order.** The runner applies any file not yet recorded, so a database that already has 1521 still gets 1420 and 1500 to 1502. 1521 names no table of the others. Read in `packages/db/src/migrate.ts`, not run on such a database.
- **Feature keys.** `money.packs`, `finance.tax` and `invoicing.core` are once each in `features.ts`, in that order. `testing.ts` and `test/billing/support.ts` leave all three out of the test plans. The procedures and both contract index files hold each entry once.
- **Frozen files.** `node tools/checks/frozen.mjs` and `--reviewed` exit 0 (53 files). The merge brings one changed frozen file, `docs/contracts/tenancy.md`, with T15K's record lines; its hash is that of T15K's last record.
- **T15I's code against T15K.** `packages/server/src/invoicing` imports nothing of `finance/` or `packs/` yet; it uses `@erp/country-packs`, `@erp/tax` and `money/entities.ts`, whose used exports kept their form. The names T15IS05b needs exist: `requirePack`, `packCodesAt`, `taxFind`, `settingsOf`, `registrationsOn`, `checkVatNumber`, `storedVatCheck`. The two parts use separate error classes, audit actions, events and isolation inputs, and nothing uses the removed `starter.ts`.

## Tests

- The run of the merge (`.tmp/merge1-beside.log`, started by the orchestrator): typecheck, lint, check and 210 test files, 5,342 tests, all passed.
- K1 of the merged code (`.tmp/merge1-k1.log`, started by the orchestrator): 0 leaks in 2,597 cases; 101 of 101 tables, 240 of 240 procedures, 49 of 49 jobs.
- Suites that run left out, run by this review (`.tmp/merge1-review.log`): `packages/tax`, `country-packs`, `einvoice`, the permission matrices of parts 14 and 15, the isolation files of parts 14 and 15 with the generated one, the CRM template, builder grants, publish of a unique field, `tools/kpi`, `tools/seed`. 91 of 92 files and 11,206 tests passed, 4 skipped.
- The one file that failed was `tools/kpi/test/kpi.test.ts`: its `beforeAll`, which starts a whole Vitest run, passed its 10 s limit. It failed again in a run of `tools/kpi` (`.tmp/merge1-review2.log`), then passed twice when run by itself (22 of 22), with another checkout's suites on the machine. The merge does not change the file; `docs/DECISIONS.md` (TDSNS14) records the same time limit under load. Judged to be time only.
- No full `pnpm verify` was run; the next step runs one.

## Changed

Nothing in the code, tests or documents. Only this report was written.

Open: `tools/kpi/test/kpi.test.ts` can pass its 10 s hook limit when the machine is busy; if the next full verify fails there only, run that file alone before looking for a cause in the merge.
