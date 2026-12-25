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
