# Review of merge 3 (86dcb299c, with 2dbfa7498)

**APPROVED.** Nothing of either side is lost. Three low findings; the patch repairs the first.

## Findings
1. LOW (repair in review.patch, not applied). The merge moved T15K's cases to `isolation/part-15-tax.test.ts` and `matrix/part-15-tax.test.ts` (byte-identical to ours; `part-15.test.ts` is T15D's). Rows TV-1, TV-2, TV-3, TV-8 and TV-9 of docs/THREAT_MODEL.md and the head of `packages/server/test/isolation-inputs/finance.ts` still name `part-15.test.ts` as the proof. The second file lies under `packages/`, so applying the patch makes an earlier full verify stale: apply it before the next one.
2. LOW, open. T15IS16b, which is to map `service_place`, is named in crm-template.test.ts and FINDINGS.md but is in no tracked plan.json and has no step file. The step must exist, or the exemption stays.
3. LOW, open, not from this merge. Planted fault: taking `invoicing.core` out of the exclusion in `packages/server/src/testing.ts` (so the test plan has it) is noticed by none of the 3 files run (45 tests green). It is a test helper; the product's plans are not touched.

## Answers
1. **Lost?** No. Line comparison of all 47 files both sides changed; every file only one side changed equals that side, except crm-template.test.ts (question 3). Counts in tenant-tables (59 restore, 59 + 2 keep, 8 guard) are the sum of both sides. Fewer `expect` than a side has: country-packs cross and eu, tax edge and starter (removed on our branch before the merge); scopes, connectors/leak, isolation/procedures, ci-workflow (as in 6694df5e0). No skip added, no limit raised. `fingerprint`: no line differs from 6694df5e0.
2. **Security**, by rule:
   - Sign-in, network allow-list, tenant stage, feature, grant: on the common request path (middleware/rpc.ts, context.ts); invoicing and finance procedures declare feature and grant in the contract and have no route of their own.
   - `/api/v1` keys: only procedures with `publicApi: true`; none of ours. Handlers use `tenantContext`, which throws for a key.
   - Audit log: `tax_registration` and `vat_check` are cut for readers without `customize`. `invoicing_settings` rows are not cut: every member reads the same values by `invoicing.settings.get`.
   - Hidden fields and system columns of the invoice types: record store; matrix part-15 and api-keys tests pass on the merged template.
   - Payments table: `protect`, no DELETE, change and period triggers, `guard`, row factory. No procedure uses it yet.
   - **Not in this merge:** `checkWrite` and `fromRequest` are neither in 6694df5e0 nor in f1fd90d20 (`checkWrite` is in origin/main 0255113b2; I found `fromRequest` in none of the three). I found no button conditions in the merged workflow code I looked at. So these could not be judged here: check them at merge 4.
3. **crm-template.test.ts**: still as strong. One named column is exempt; it must be optional, unmapped and present. It fails when the column is mapped; any other unmapped column still fails.
4. **Contracts and documents**: 53 frozen files match, also with `--reviewed`. The tenancy.md line b14bc011 was reworded from a merge line to a change record, because a hash can be a merge parent once; its text says so and its review covers that hash. No other line lost, none doubled. Two sha256 stand in two CONTRACT lines each; both already did in 6694df5e0.
5. **Migrations**: empty: 196 applied. Our branch's 180, then 16. T15D's 191, then 5. A repeat on ours: 0. All three schemas are the same (sorted pg_dump, 35,162 lines). 1516 goes in after 1520 and 1521 on our databases, without harm.
6. **`unhandled`**: right on 7 made-up lines (plain, coloured, `Type Errors`, a test title) and on 23 real logs: it finds the one with unhandled errors and no other. It is asked only for a red run, so it cannot refuse a green one. It can refuse a "time only" run if a test prints such a line itself, which is the safe side. By reading only: it does not cover typecheck, lint or check being cut off by a red test phase; that gap is older.

## Planted faults: 10 of 11 noticed
Payments out of TENANT_TABLES; payments `restore` instead of `guard`; settings grant out of the extras; settings row factory out; isolation input of settings.set out; settings.get out of the billing matrix; `customize` off settings.set; tax registrations uncut in the audit; `invoicing.core` out of the contract list; a template column wrongly mapped. Not noticed: finding 3.

## Ran
Scratch worktree of 2dbfa7498 and a PostgreSQL cluster of my own (port 5437), through `t15i-checks.mjs side`; both removed. No full verify, no K1, no typecheck or lint.
- 111 files (crm-template, intake, api-keys, webhooks, api-contract, config templates, matrix part-15, billing-stage, isolation part-15 and others): 4,287 passed, 4 failed. Cause: my cluster was SQL_ASCII, without the ICU collation. Rebuilt as UTF8, the two files concerned passed.
- 8 files (client-role, isolation tables, public-api, tenant-tables and others): 638 passed; restore/swap failed as pg_restore went to port 5432 (my port redirect works for Node only); passed with the port in .env.test.
- 24 files (restore/swap, audit, isolation procedures, webhooks, matrix part-14): 1,575 passed, 1 timed out at 5 s (part-14-numbering, case 6); it passed in the next run.
- 12 files (part-14-numbering, crm-template, isolation part-15, invoicing): 218 passed.
- `node tools/checks/frozen.mjs`, also `--reviewed`: ok. Migrations as in 5. My first run of the planted faults was stopped by its time limit while it waited for another agent's verify; the second ran to its end.

## Read
CLAUDE.md; autobuild/CHAIN.md (merge rules); t15i-checks.mjs; the diffs of both sides for packages/db, config, api-contract, permissions, server, server-admin, tools; server/src/invoicing/settings.ts, finance/vat.ts, packs/tax.ts, procedures/{invoicing,finance,audit}.ts, context.ts, middleware; migrations 1516, 1520, 1521; docs/DECISIONS.md (CONTRACT lines), THREAT_MODEL.md, contracts/tenancy.md; T15Imerge2b.review.md; tools/checks/frozen.mjs (in part).
