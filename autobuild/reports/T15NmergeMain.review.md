Verdict: approved. No changes needed.

Reviewed: the merges `914b9bbbf8` (main `27f5462cf`) and `beb94bb41e` (main `d6a2ca746`), with the commits
`d4b75fd59f` and `e581a4d4ce` after them. `58a1cace08` ("autobuild: replan") arrived during the review; it touches
only `autobuild/` and was not reviewed. Only the joins were judged, not main's own work.

## Findings

MUST: none.

SHOULD: none.

## Changed frozen file

`docs/contracts/tenancy.md`: approved. Taking main's file and adding the one clause "no `DELETE` on
`tax_nexus_alerts` (an alert is kept as what the company was told); " after the `file_objects` clause of §1.4 gives
exactly the branch's file, for all three merges:

| main | main's hash | plus the clause | branch's file |
|---|---|---|---|
| `d156b873f` | `371461f1…` | `d764536f…` | `aed3720e27`: `d764536f…` |
| `27f5462cf` | `164b3f1a…` | `c5222008…` | `914b9bbbf8`: `c5222008…` |
| `d6a2ca746` | `2274d616…` | `100e38be…` | `beb94bb41e`: `100e38be…` |

No other frozen file differs from main. `tools/contract-frozen.json` differs from main only in this file's hash.

The T15N lines `- CONTRACT` in `docs/DECISIONS.md`:

- line 14098 (`de150330…`, change record of T15NS01): not touched by the merges.
- line 14106 (`d764536f…`, rewritten from a merge line): **true**. The clause is the one T15NS01 wrote, unchanged. The
  line was a merge line of the two hashes it names (seen at `503225d383`). A merge line of main does name the second
  hash (line 10962, `2bf8d45d…` merge of `02f4b77c…` and `371461f1…`).
- line 14114 (`c5222008…`, rewritten from a merge line): **true**, by the same proof. Main's merge line is 14085,
  `2274d616…` merge of `1cb971b5…` and `164b3f1a…`.
- line 14117 (`100e38be…`, merge line of `c5222008…` and `2274d616…`): true; both are the files of the merge's parents.

`node tools/checks/frozen.mjs --reviewed`, run before this file existed, reported only that this report was missing
(for lines 14106 and 14114).

## What was checked

1. **Nothing lost or doubled.** For both merges the files changed on each side were compared by script. No file differs
   from main that the track had not touched. The only file that differs from the track's side without a change of main
   in that merge is `autobuild/CHAIN_C.md`, which now equals main. `packages/server/package.json` and `pnpm-lock.yaml`
   also equal main (`@erp/tax` was added by both sides and stands there once). In files both sides changed, the lines
   added and removed are those of each side, apart from the joined counts, `&&` endings, the test title, tenancy.md
   §1.4 and the new lines of `docs/DECISIONS.md`. Every hunk of `git diff origin/main HEAD -- packages docs tools`
   (26 files) is the track's own.
2. **Lists.** `finance.nexus` stands once and last in `features.ts` and in `contract.test.ts`, and is left out of the
   test plans in `testing.ts` and `billing/support.ts` beside main's new keys. `client-role.extras.json`: main's 229
   entries and the alerts, 230 without a double. Restore counts: 61 `restore` (main's 60 and one), 65 `keep` as on
   main. `tenant-rows.ts` has one factory for the table. The kinds `finance.nexus.reached` and main's
   `staff.read_tests` both stand, each with its four texts.
3. **Main's code around `nexus-alerts.ts`.** `write-path.ts` (`commitChange`), `notify.ts` and `listTenantMembers` did
   not change, and `tenant-admins.ts` has no change from main, so the lock, the one change for row, audit, event and
   notification, and who is told mean what they meant. `tenant-db.ts` now notes a write after a commit; a refused raise
   (rolled back) notes nothing. The alert lock's key is used nowhere else. T15K's registrations take the tenant's
   entity lock, which the alert store never takes, so there is no lock cycle between them. `grantHolders` keeps its
   default `manageMembers` for `tenantAdmins`, its only other caller. T15K stores a US registration's region as the
   pack's region code, the form the alerts use. Nothing outside its tests calls the alert store yet.
4. **Export, deletion, restore.** The export reads its tables from the catalog and leaves out only named ones; the
   alerts are not among them. `tenant_fn.purge_order()` lists the table in every local tenant database that has it,
   and the deletion runs as the owner role, so the missing `DELETE` does not hinder it. The restore takes its tables
   from `TENANT_TABLES`; the alerts have no `version` column and no key a client saves against, so main's lists in
   `restore/versions.ts` need no entry.
5. **Migration 1545.** Additive, a free number, no other migration touches the table. Main's newer tenant migrations
   change neither `tenant_fn.protect` nor the default grants. In the local databases both app roles hold SELECT,
   INSERT and UPDATE only, and the policy `tenant_isolation` compares `tenant_id`.
6. **Protect lists.** `packages/db/test/feed-lock.ts` is gone on main, so taking it out of `autobuild/plan.json` was right.

## Not done

- No fault was planted: the order for this review allows no change of any file but this report.
- No full `pnpm verify`.
- That T15I and T15U are unfinished (`docs/DECISIONS.md`) was checked only as far as: neither has a report on this branch.

Ran:

- `git fetch origin main`, `git show --cc` of both merges (read in part; the script of point 1 covers all files),
  `git diff origin/main HEAD`, `sha256sum` of tenancy.md at 25 commits and at the merge parents.
- `node tools/checks/<name>.mjs`, each ok: frozen, contract, migrations, feature-keys, db-access, record-tables,
  log-tables, json-types, notify-only, markers, runbook, settings-docs, layout, imports, owner-docs, literal-text,
  licences, public-api. `frozen --reviewed`: see above.
- `pnpm --filter <package> typecheck` for `@erp/db`, `@erp/config`, `@erp/api-contract`, `@erp/server`: no error.
- `pnpm test <path>`, one at a time, all passed:
  - `packages/server/test/finance/`: `nexus-alerts` 18, `nexus-notice` 10, `nexus-figures` 30, `registrations` 24
  - `packages/server/test/isolation/`: `nexus` 1, `part-15` 4
  - `packages/server/test/notifications/kinds` 11, `packages/server/test/staff-access/many-members` 3
  - `packages/db/test/`: `tenant/tax-nexus-alerts-table` 23, `tenant-tables` 8, `lifecycle/purge` 6,
    `contract/client-role` 26, `contract/sql-isolation` 30
  - `packages/api-contract/test/contract` 19
  - `packages/server-admin/test/`: `lifecycle/export-pieces` 6, `restore/swap` 28
- `psql` on the local tenant databases: grants, policy and place in `purge_order()` of the table.

Read:

- The track's whole diff against main, except its test files `nexus-*.test.ts` and `tax-nexus-alerts-table.test.ts`,
  which were run and not read.
- `packages/server/src/finance/`: `nexus-alerts.ts`, `nexus-figures.ts`, `registrations.ts`, `errors.ts`, and
  `tax-settings.ts`; `vat.ts` and `tax.ts` were not read.
- `packages/server/src/tenant-admins.ts`, `notifications/notify.ts`, `listTenantMembers` of `auth/members.ts`.
- Main's changes in `packages/db/src` to `tenant-db.ts`, `tenant-tables.ts`, `migrate.ts`, `online.ts`,
  `role-safety.ts`; `purge.ts` and the first part of `touch.ts`; migration `1135_purge_batch.sql`.
- `packages/server-admin/src/restore/versions.ts`, the table selection of `lifecycle/export.ts`.
- The T15N section of `docs/DECISIONS.md`, `docs/design/part-15.md` R6 and R7, `autobuild/reports/T15NS01.review.md`.
