Approved: merge 96af12e96 (merge point 2a of T15I, T15D at 3b1fec3e1) keeps both sides; no fault of the merge found, nothing changed. Its test run is red: four cases of one frozen test pass their 5 s limit, and they fail the same way when the file runs alone.

This judges the merge only, not what each side did on its own. No brief exists for it; the rules are `autobuild/steps/NEEDS.md`, "Merge n, in exact commands".

Frozen file changed by the merge, reviewed and approved: `docs/contracts/tenancy.md` (§1.4, one sentence).

## What was checked, and how

- **Lines.** A script counted every line of the 46 files T15D's side changed since the merge base `73dab2b50`, in the base, both parents and the merge. Only lines a merge must rewrite differ: counts, titles, commas, the §1.4 sentence, one hash, the new record line. A fresh `git merge-tree` of the parents differs from the merge only in the conflicted files, this track's own run files and the 15 removed files of `autobuild/steps`.
- **Documents.** `docs/DECISIONS.md`, `docs/KPI_LOG.md` and `docs/RUNBOOK.md` hold every line of both parents, in each parent's order, none doubled. No conflict marker is left (`autobuild/archive` was not searched). `autobuild/kpi.json` has T15D's K3 and K6 and this side's K1 and K2; git merged it alone.
- **`packages/db/src/schema/tenant.ts`.** 98 top-level blocks: 87 of the base, 5 of this side, 6 of T15D (five tables and `taxRate`), each byte for byte that of its side. The ten new tables of both sides were compared by script with `erp_test`: columns, types, not null, whether a default exists, and check names agree. The primary keys were read against the migrations. Indexes were not compared by the script.
- **`packages/db/src/tenant-tables.ts` and its test.** 57 restore, 40 keep (38 without the feed), 2 counter, 2 transient, 5 guard: 106 entries, and `erp_dev` and `erp_test` have 106 tenant tables. `tenant-rows.ts` holds every factory of both sides.
- **Restore.** `replay.ts` and `swap.ts` are T15D's files; this side did not change them. The new check acts on `guard` tables only: `storage_state`, the three invoice tables and `document_renders`. The tables of T14K, T15K and T15I are `restore` or `keep`, so it does not touch them.
- **One side against the other.** The columns that `docs/ARCHITECTURE.md` (e-invoice, record source of each member) names exist in 1512. The `for key share` of `period_guard` on a legal entity does not conflict with the `for share` of the invoicing settings. No code of either side writes tenant data under repeatable read or serializable, as T15DS01 assumes. The two steps of T15D bring no feature key, procedure or kind of audit object.

## The contract §1.4 against the grants

Read in the migrations, in `packages/db/test/client-role.extras.json`, and with `has_table_privilege` in `erp_dev` and `erp_test`. `erp_client` and `erp_admin` have the same rights on each table; `erp_dispatch` and `public` have none; nobody has TRUNCATE, REFERENCES or TRIGGER; there are no column grants.

| Table | Contract and real grant | As narrow as it says |
| --- | --- | --- |
| `tenant.legal_entities` | SELECT, INSERT, UPDATE | yes |
| `tenant.country_pack_entities` (1420) | SELECT, INSERT, UPDATE | yes |
| `tenant.tax_vat_checks` (1502) | SELECT, INSERT | yes |
| `tenant.period_locks` (1511) | SELECT, INSERT, UPDATE | yes |
| `tenant.rt_invoice`, `rt_invoice_line`, `rt_invoice_tax` (1512) | SELECT, INSERT, UPDATE | yes; the guard trigger is on each |
| `tenant.document_renders` (1513) | SELECT, INSERT | yes |

`tax_entity_settings`, `tax_registrations` and `invoicing_settings` have all four rights, as the general rule says; they are no exceptions. Row-level security is on and forced, with the policy `tenant_isolation`, on all ten new tables. `erp_client` may run no `security definer` function of `tenant_fn`; `erp_admin` may run the restore and purge functions, which delete by design (§1.7).

The merged sentence has every exception of both sides with its reason; only the `and` before `tenant.tax_vat_checks` went. The record line in `docs/DECISIONS.md` names the hashes of both parents, and its own hash is that of the file and of `tools/contract-frozen.json`. `node tools/checks/frozen.mjs` and `--reviewed` exit 0 (53 files).

## Tests

- **Run of the merge** (`.tmp/merge2a-beside.log`, started by the caller): exit 1. 321 test files passed, 1 failed, 2 skipped; 6,776 tests passed, 4 failed, 7 skipped. Typecheck, lint and check passed: the script names what fails, and it named the tests only.
- **The failure:** the four timed cases of `packages/db/test/contract/sql-isolation.test.ts`, each `Test timed out in 5000ms`.
  - Run again alone, with nothing beside it (`.tmp/merge2a-review1.log`): the same four fail.
  - With `--testTimeout=60000` on the command line only (`.tmp/merge2a-review2.log`): 5 of 5 pass, in 4,994, 5,014, 5,499 and 5,048 ms. So no row of another tenant was reached; only the time fails.
  - Likely cause: each case visits every tenant table as two roles, each time on a new connection, and there are now 106 tables instead of 101. Merge 1 passed with 101. T15IS02a measured 3.3 to 3.9 s before that. The file itself is the same in both parents and the merge.
- **K1** (`.tmp/merge2a-k1.log`, started by the caller): exit 0, 0 leaks in 2,617 cases; 106 of 106 tables, 240 of 240 procedures, 49 of 49 jobs. It took 342 s; merge 1 took 312 s.
- Not run: full `pnpm verify` (the next step runs one), `pnpm test:split`, browser suites, K2 to K8.

## Changed

Nothing in the code, tests or documents; only this report was written. `autobuild/kpi.json` is changed in the working tree by the K1 run of the caller (its K1 line). The time limit was not raised: the file is a frozen contract test, no brief names it, and the merge did not change it.

Open: the next full `pnpm verify` will very likely be red on the four timed cases of `packages/db/test/contract/sql-isolation.test.ts`, and running the file alone no longer clears it here. The gate takes that as "time only" when the report and `docs/DECISIONS.md` say so. A repair exists, not in `main` and not reviewed here: commit `26041ed09` on `origin/claude/final-build-sql-isolation-slices-d`, which splits each case into slices of 20 tables and has its own CONTRACT line.
Open: K1 took 342 s on this machine and `accept:run` stops it at 240 s (merge 1: 312 s, so it was over before this merge); it matters to T15IS11b, T15IS12 and the acceptance.
