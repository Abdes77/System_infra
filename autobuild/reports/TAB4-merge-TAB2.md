# TAB4: merge of TAB2 (`main` at 44bf6a0d121e5c384ce113961b9c397b1ea07009)

Merge base 25691b4a5; our side 7809452d4. Every count below was worked out as `main`'s list plus the entries our side added since the base.

## Conflicts and what was kept

Both sides everywhere, main's lines first where the order is free.

| File | Kept |
| --- | --- |
| docs/DECISIONS.md | main's sections whole, ours last, with the line of this merge |
| docs/KPI_LOG.md | main's rows, then our six |
| packages/api-contract-admin/src/contract.ts | the schemas and types of the reports and of the proposals |
| packages/api-contract-admin/test/contract.test.ts | both lists; title: seven need `experiments.read`, seven `experiments.manage` |
| packages/db/src/tenant-tables.ts | `experiment_totals` and `experiment_proposals`, both `keep` |
| packages/db/test/client-role.extras.json | the line of each of the two tables |
| packages/db/test/tenant-rows.ts | both row factories |
| packages/db/test/tenant-tables.test.ts | `keep` 71 in all (main 70, ours 1) and 66 without the feed and the payments (main 65, ours 1), in assertions and titles; TAB4 added to the list of tracks |
| packages/server-admin/src/audit.ts | the two read procedures of each side |
| packages/server-admin/src/experiments/index.ts | the exports of both |
| packages/server-admin/src/experiments/walk.ts | main's walk as it is; of ours only the word `export` before `FEATURE` |
| packages/server-admin/src/fleet/alert-rules.ts | main's 13 rules and our 2: 15; `ads_wrong_account` stays last |
| packages/server-admin/src/fleet/locales/en.json | the texts of all rules |
| packages/server-admin/test/experiments/permissions.test.ts | main's file with our four procedures; titles say fourteen (10 and 4) |
| packages/server-admin/test/fleet/alert-rules.test.ts | both lists; 15 units (13 and 2) |
| packages/server-admin/test/gate/gate.test.ts | both lists, sorted |
| packages/server-admin/test/lifecycle/alert-rules.test.ts | 22 units (20 and 2); the comment names the rules of all tracks |
| packages/server-admin/test/tenant-access/logged.test.ts | see `Merged by hand:` |
| packages/server/src/experiments/index.ts | the exports of both |
| packages/server/src/experiments/tenant-store.ts | main's code; both sides had exported `mustBeAllowed`, our comment stays because it names proposals too |
| packages/server/test/experiments/kinds.test.ts | the exact list with the names of both, sorted |
| packages/server/test/isolation/experiments.test.ts | see `Merged by hand:` |

`packages/server/src/experiments/kinds.ts` was no conflict: main did not change it, `Proposer` is ours. `pnpm-lock.yaml` was no conflict and `pnpm install` left it as main has it. autobuild/{plan,state}.json, SPEC.md and PLAN_REVIEW.md are ours, autobuild/kpi.json is main's.

`pnpm contract:record` said `nothing to record`: this branch changed no frozen file, so there is no merge line. Migrations: TAB2 has 4310 to 4314, we 4330 to 4333; no number or name twice.

## Silent collisions

Merged by git without a conflict, and wrong:

1. packages/db/test/tenant-tables.test.ts: both sides had raised the list of `keep` for the tables of tests from three to four entries; with both tables it is five.
2. packages/server/test/isolation/experiments.test.ts: both titles said "four tables" (each side added another one); it is five, and so is the count inside, which was a conflict.
3. packages/server-admin/test/experiments/permissions.test.ts: "open none of the twelve" is fourteen now.
4. packages/server-admin/src/lifecycle/export-columns.ts, a new guard of main: only a table named there is in the export of a workspace, so `experiment_proposals` would have been left out without a word. It is named with all its columns, and `decided_by`, the id of a staff member, is written as `staff`, as for `experiments`.
5. docs/ARCHITECTURE.md, a new guard of main in logged.test.ts: every procedure that opens a tenant stands in the row of its access. `proposals.list` and `proposals.decide` were added there.
6. packages/server-admin/test/tenant-access/logged.test.ts: main's check of what fleet/alert-rules.ts takes from the folder of the tests looked only at files directly in it, so our `propose/alerts.ts` would have passed unseen. It now looks at the whole folder, names both files, and asks of `propose/alerts.ts` too that it opens no tenant.

Merged by hand:

- packages/server/test/isolation/experiments.test.ts: main moved its helpers to experiment-tools.ts and gives each tenant a row of `experiment_totals`; ours gives each a row of `experiment_proposals` and attacks it. Both rows are planted, all five tables are attacked, and our two `update` cases stay.
- packages/server-admin/test/experiments/permissions.test.ts: main's reads `report` and `forecast` and our four procedures are attacked by every role and session; no case was dropped.
- packages/server-admin/test/tenant-access/logged.test.ts: main's new entries, its wider list of openers and its cases, with our entry, our eighth moved file, our source guard for experiment-proposals.ts and our two cases. The importers of the folder are the union; six reads fail closed (5 and 1). Our two procedures were added to main's cases that run as `admin`.
- packages/server-admin/src/experiments/walk.ts: the walk that closes the tests of who lost the feature is main's, unchanged.
- packages/server/src/experiments/tenant-store.ts: main's; `mustBeAllowed` is the same function on both sides.
- packages/server/src/experiments/index.ts, packages/server-admin/src/experiments/index.ts, packages/server-admin/src/audit.ts (`READ_ONLY_PROCEDURES`), packages/api-contract-admin/src/contract.ts (the permission of each procedure): unions.
- packages/server-admin/src/lifecycle/export-columns.ts: what leaves in an export (point 4 above).
- packages/db/src/tenant-tables.ts, packages/db/test/client-role.extras.json, packages/db/test/tenant-tables.test.ts, packages/server-admin/test/gate/gate.test.ts, packages/api-contract-admin/test/contract.test.ts: exact lists of rights, tables and procedures, unions.

## Repairs after the merge

On the committed merge c4d5f577a.

- packages/server/test/export/export-secrets.test.ts was red (a guard of main, not among the suites named for this merge): `experiment_proposals.input_tokens` and `.output_tokens` look like secrets by name. They are counts of what the model used, as `ai_messages.tokens`, and stand in its list with that reason, which is how the guard asks for it.
- packages/server-admin/test/export-delete/export-delete.test.ts: our case also proves that a proposal declined by staff is exported with `staff` in `decided_by` and without the id.

## Results

- `pnpm db:migrate`, `--target test`, `--target split`: exit 0 each; 31, 31 and 47 files applied.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, before and after the repairs.
- `node tools/checks/frozen.mjs --reviewed`: exit 0, `54 frozen files match the manifest and are reviewed`.
- The ten suites named for this merge, on c4d5f577a: exit 0, `Test Files 379 passed (379)`, `Tests 11233 passed (11233)`. Not run again after the two repairs, which change only the two test files above.
- Beyond them: packages/server/test/{export,ai,ai-eval,api-keys}, packages/records/test/owner, packages/server-admin/test/{export-delete,overrides,restore}, tools/checks, apps/admin/test: exit 1, 1 failed, 2737 passed, 1 skipped (api-keys/latency.test.ts runs one of its two cases by `ERP_KC9`); the failure is the one repaired above. A first start of this run was cut off when the container restarted and counts for nothing.
- After the repair: packages/server/test/export, packages/server-admin/test/{export-delete,lifecycle}: exit 0, `Test Files 23 passed (23)`, `Tests 348 passed (348)`.
- With both repairs in: all of packages/server-admin, packages/server/test/{auth,jobs}, packages/api-contract and tools: exit 0, `Test Files 501 passed | 3 skipped (504)`, `Tests 8939 passed | 8 skipped (8947)`. Which 8 were skipped was not looked up.
- Not run: a full `pnpm verify`, browser tests, `pnpm kpi:k1 --gate` (all of TAB4M2).

## For TAB4M2 and the briefs after it

- The head is `main` 44bf6a0d1, not 15774e4fd. In the folders of the experiments of both servers and in packages/experiment-rules only the comment of packages/server/src/experiments/tenant-tick.ts differs. The signatures TAB4M2 quotes were compared by reading and are the same.
- TAB4M2, "Done when", asks for a line in docs/DECISIONS.md that the head was taken before TAB2 is in `main`. That is no longer so: TAB2 is in `main`, and the merge line says it.
- The reports of TAB2 are in autobuild/archive/TAB2/reports/. `Frozen:` is none: this branch changed no frozen file.
- That comment holds a new rule of main: a step that applies a result asks `accountOpen` of `@erp/jobs` with the tenant's billing stage, and does nothing while the account is not open. Our loop asks the AI for a tenant after `tenant_runtime` alone (`askTenant`, propose/runner.ts), and TAB4S04b starts tests. Not changed here, because it is a rule of behaviour and no repair of the merge; it has to be settled before TAB4S04b.
- `startPlatformTest` of TAB2 reads its forecast on a second connection inside the caller's transaction (at most 5 s, then none). Rule 8 of TAB4-common.md forbids that; the briefs expect `forecastAhead` of TAB3 to end it, so it stays as it is until TAB4M3.
- New for every table or column a later step adds in schema `tenant`: packages/server-admin/src/lifecycle/export-columns.ts. For every procedure that opens a tenant: its row in docs/ARCHITECTURE.md.
- New rule 17 of autobuild/RULES.md and CLAUDE.md, blocks first: TAB4S07c builds pages, so its report needs `NOT FROM BLOCKS: <screen>: <reason>` for what is coded by hand.
- Counts for the merge of TAB3: `keep` is 71 and 66 now, so with one table more 72 and 67, not the 68 and 66 of TAB4-session.md. Fleet rules are 15, all rules 22.
