APPROVED AFTER REPAIR

# Review: the rule of the restore functions (tenant migrations 3811 to 3815)

Independent tenant-isolation review (docs/REQUIREMENTS.md section 12) of `git diff origin/main...HEAD` on
branch `claude/chain-f-restore-rule` at 79f7a5dbda, 31 December 2026. Model and effort: Fable, high. The
reviewer did not see the work being made, formed its own view from the code and from runs, and read the
builder's account (`autobuild/reports/RESTORERULE.md`) last. The changed frozen file is
`docs/contracts/tenancy.md` (§2.5); its record in `docs/DECISIONS.md` names this report.

No fault was found in the five migration files. They are byte for byte the files of the track
(`origin/claude/final-build-ts10b-f` and `-e-a`: the same blobs), and no migration 3816 is needed.
One gap in a test was repaired, and one sentence of `docs/DECISIONS.md` made exact.

## How it was tried

Everything was tried as the roles `erp_client` and `erp_admin` on scratch databases of this review, made
with `migrate` of `packages/db/src/migrate.ts` and dropped at the end:

- `new`: empty, then every file of this checkout in file order (297 files);
- `main`: main's 292 files, then this checkout, which applied exactly 3811 to 3815;
- `old`: main's 292 files only, to compare with;
- copies of these for the website tables, for planted tables and for planted faults.

The tests ran with the repository's vitest configuration, its database URLs pointed at a scratch database
and without its global setup. The global setup migrates `erp_test` and drops the scratch template of other
checkouts, and another build was running its tests on `erp_test` at the time. No shared database was
migrated, set up, rebuilt or dropped by this review.

## What was tried, and the result

| # | Tried | Result |
|---|---|---|
| 1 | Every table of schema `tenant` (164), for a workspace in `legacy`, `copying`, `split` and without a state row, with a row of every factory of `tenant-rows.ts`: what `erp_admin` may do itself (delete its rows, insert them again) against what `restore_stage_put` and `restore_swap` do for it (an empty page, the live rows, a merge) | The rule answers `replace` 126, `compare` 5, `leave` 5 (3 for a `legacy` workspace), `refuse` 28. The functions wrote no table `erp_admin` may not write itself but the eleven the rule names at point 3, as §2.5 says. No table with rule `compare`, `leave` or `refuse` was written. No table of kind `restore`, `counter` or `guard` is refused |
| 2 | The catalog: every trigger, row policy, column grant, rule, event trigger, foreign key with an action, partition and view of the schema | The only tables with a trigger of their own are refused, compared or left alone, but `records` and `record_index` outside `split`, where the guard of 0255 lets every role write. One policy per table, the tenant's. Two cascading foreign keys end in tables `erp_admin` writes itself; two more are between refused tables |
| 3 | Sign-in policy, audit and change logs, outbox, staff access, the stage, payments, experiments, period locks, as replace and as merge | `invalid_table`, three times each |
| 4 | A forged posted invoice: as a full page beside another table; with the page's columns cut down to `tenant_id`; as a merge with and without columns | `changed_since:rt_invoice`, with no statement run on the other table before the refusal (a notice trigger on it stayed silent); with the columns cut down the swap goes on and writes no invoice row (same `xmin`) |
| 5 | The record layout: another value, as replace and as merge | `changed_since:storage_state`, the row untouched |
| 6 | `records` and `record_index` of a `split` workspace, a planted row and an empty page; a `moved` placement and an empty page of column rows | accepted, zero deleted and zero inserted, the rows untouched |
| 7 | The four website tables, made on a scratch copy from the files of track TWS1 (4502 to 4508) with their guards | `invalid_table` for `sites`, `site_versions`, `site_approvals` and `site_flags`, though `erp_admin` holds `INSERT` and `DELETE` on all four. `site_previews`, `site_outcomes` and `site_images` have no trigger and are written, as `erp_admin` may itself |
| 8 | Names: quoted, other case, a space or a line end or a tab behind, a zero-width character, a schema in the name, 63, 64 and 200 characters, `%I`, a statement behind a `;`, empty, null; real tables made with a quote, a space and `; --` in the name and one named `text`; a view with all rights granted; a partition and its parent; a table named `audit_zz` | every name that is not a table of the schema as the catalog spells it is refused; the real table with the odd name is written correctly and nothing else is touched; the view, the partition and its parent, and `audit_zz` are refused |
| 9 | Temporary objects and `search_path` | neither app role may create a temporary object in the database; a `search_path` set by the caller changes nothing (each function sets its own; every type, table and function in them is written with its schema) |
| 10 | Rows of another workspace: its rows offered as a page, mixed into a page, the tenant id in capitals; a swap for A called with B set by the caller | `wrong_tenant`; B's rows keep their versions; the caller's `app.tenant_id` is B again afterwards |
| 11 | `erp_client`: the three functions and the rule, the stage table, `storage_state`, `storage.defaults`, replacing the rule, a temporary function or table | `42501` each. `erp_admin`: may not run the rule, read or write the stage, write `storage_state` or `storage.defaults`, replace or alter the rule, grant itself a right, or become `erp_migrator` |
| 12 | Owners, grants and settings of the four functions after all five migrations | owner `erp_migrator`; `restore_stage_put`, `restore_stage_clear`, `restore_swap`: security definer, `execute` for `erp_admin` only; `rule_of_restore`: not definer, stable, `execute` for its owner only; `search_path = pg_catalog, pg_temp` on all four; nothing for `public`. No other function calls them |
| 13 | A database that had the five files and one that gets them now | the same definitions, owners, grants and settings of the four functions in `new`, in `main` and in the six shared databases that held the files already (read only); the same hash over every function of the application schemas in `new` and `main` |
| 14 | The release order: main's `swap.ts`, `replay.ts` and `errors.ts` put into the worktree for runs of `swap.test.ts` against `main`, then restored | As the test is (its workspaces have a layout row): 24 of 33 cases fail, and every restore in them ends `failed` with `changed_since:storage_state` or `changed_since:rt_invoice` (`internal` where the function itself refuses). The refusal is thrown inside the swap's transaction, which rolls back (read in the code). With the layout rows removed, on a copy whose default layout is `legacy`: the run of A ends `done` and KR2 holds every table against the snapshot (its one red line is the probe's own: it asks for a layout row); V, which has invoices, is refused `changed_since:rt_invoice`. Refused or right, never wrong |
| 15 | A new table whose author forgets the rule: four tables planted on a scratch copy and named in the manifest for the run | kind `restore` without `DELETE` for `erp_admin`: red (`refused, must be replaced`); kind `guard` without it: red (`must be left alone`); kind `keep` with a trigger: red (`replaced, must be refused`). Kind `guard` with a trigger and all rights: green before the repair below, red after it |
| 16 | Nine planted faults, one at a time, on a scratch copy: the website names gone; the invoices at `replace`; only `INSERT` asked; the placements at `replace`; `split` not seen; the layout at `leave`; the swap writing what it should leave; the comparison switched off; the put not asking the rule | each one red in `packages/db/test/restore`, `documents/tables.test.ts` or `tenant-restore.test.ts` |
| 17 | The changed assertions of main | `tables.test.ts`, `swap.test.ts` (KR2 and the placement case), `functions.test.ts`, `api-keys.test.ts` and `tenant-restore.test.ts` assert what the rule does in place of what it stops; none asserts less than the rule gives, and `rule.test.ts` holds the rule against the manifest and the catalog, not against itself |
| 18 | `docs/contracts/tenancy.md` §2.5 and the `CONTRACT` record | the clause is the track's, word for word, and says what the functions do; the hash in `tools/contract-frozen.json` is the file's; only this clause changed; nothing of a type that moves came along (the three tables of 3301 it names are in main) |

## Repaired

- `packages/db/test/restore/rule.test.ts`: a table of kind `guard` on which a trigger narrows what
  `erp_admin` may write must be left alone by the functions, whatever rights the role holds. Before, the
  test asked for `replaced` and was green for such a table. Red first: the new assertion in "a kept table
  that a trigger guards must be refused" failed (`expected 'replaced' to be 'left alone'`); with the
  repair the planted table is named with what to do, and the real catalog passes. No table of today is
  one, so no answer of the rule changes.
- `docs/HOWTO.md`: the line on kind `guard` says the same.
- `docs/DECISIONS.md`: the line on the release order names the code `internal` too; one line records the
  repair.

## Commands

```
node_modules/.bin/tsx <scratch>/mk.mts <database> all|main          # migrate a scratch database
REVIEW_DB=<database> node_modules/.bin/vitest run --config <scratch>/vitest.review.config.mts \
  packages/db/test/restore packages/db/test/documents packages/server-admin/test/restore \
  packages/server/test/isolation/tenant-restore.test.ts
node tools/verify.mjs --only typecheck
node tools/verify.mjs --only lint
node tools/verify.mjs --only check
node tools/checks/frozen.mjs --reviewed
```

Results, after the repair:

- on `main` (gets the five files now) and on `new` (file order): 40 files, 468 tests passed, each;
- with `RECORDS_TEST_LAYOUT=legacy` on a copy whose default layout is `legacy`: `packages/db/test/restore`,
  `packages/db/test/documents`, `tenant-restore.test.ts`, and `swap`, `other-tenants`, `api-keys` and
  `guard-prints` of the server: 14 files, 237 tests passed;
- beside them on `main`, before the repair: `packages/db/test/contract` (with `ERP_CONTRACT=1`),
  `tenant/base-tables`, `registry/grants`, `tenant-tables`, `write-path/exports`,
  `definer-temp-types`, `knowledge-readers` and the admin app's `tenant-restore`: 14 files, 1,671 tests
  passed;
- `typecheck`, `lint` and `check`: exit 0 each.

## Not verified

- The ordinary test run with its global setup, `pnpm test:split`, the full `pnpm verify` and the browser
  suites: not run, for the reason above.
- The website tables are those of `origin/claude/final-build-tws1-f` as of today; the track may still
  change them.
- The merge of main back into track TS10B.
