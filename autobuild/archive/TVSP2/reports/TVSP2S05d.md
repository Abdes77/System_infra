STATUS: DONE

# TVSP2S05d · The frozen isolation contract sql-isolation.test.ts away from its 5 s limit

Cause: each of the four cases opened 192 fresh connections (96 tenant tables, two roles; twice that in split mode) one after another and waited for 21 or more statements on each. Opening 192 connections and asking one query on each takes 0.7 to 1.2 s by itself here, about half of a case. Both parts grow with every new tenant table.

Repair: `packages/db/test/contract/sql-isolation.test.ts` checks six tables at the same time (`onEveryTable`, `AT_ONCE = 6`). Nothing else about the test changed.

Seconds of each case, alone, in the file's order (fresh connection; connection that served; tenant A; tenant without rows). Lowest to highest over the runs:

| Mode | Before | After | Bar |
|---|---|---|---|
| ordinary | 1.54-1.86; 1.71-1.78; 1.70-1.92; 1.55-1.80 (3 runs) | 0.62-0.98; 0.61-0.78; 0.66-0.89; 0.68-0.78 (5 runs) | 1.3 |
| split | 2.82-3.47; 3.24-3.84; 3.54-3.92; 3.22-3.59 (3 runs) | 1.40-1.67; 1.19-1.63; 1.37-1.78; 1.24-1.61 (5 runs) | 2.6 |

Later runs of the same code: ordinary, 25 more runs, 100 cases, slowest 1.18 s; split, 3 more runs, 12 cases, slowest 1.76 s. About one ordinary run in six has cases between 1.0 and 1.2 s, so the margin to the 1.3 s bar is small in such a run. More tables at once does not help: in 10 alternating runs each of 4, 6, 10 and 14 at once the medians were 0.73, 0.84, 0.82 and 0.80 s and the slowest cases 1.23, 1.07, 1.25 and 1.15 s. The four CPUs are the limit. No slow runner was measured.

Changed product files: none
Changed sensitive files: packages/db/test/contract/sql-isolation.test.ts

## What stays the same

Kept: every table of the catalog, both roles, all tenant databases, the four contexts and their names, every statement with its savepoint, every condition and finding text, `begin … rollback`, and every assertion. No timeout argument and no work moved to a hook.

- Connections: still one new `withConn` per table and role. It is fresh for "on a fresh connection", and has just served tenant B for the second case. It never serves a second table.
- The two roles of one table run one after the other, because both work on the same two rows and a leak would make them wait for each other's locks.
- Findings keep the order of the catalog. A table nobody checked counts as a finding ("not checked").
- An error in one check still fails the case with that error. The case waits for the running checks first, so none of them runs on into the next case.

### Proof that it still bites

Copies of the old and the new test, changed only in import paths and to write `found` to a file, ran against scratch databases cloned from `erp_test`. The copies and databases are gone from the working tree and the server.

| What was broken | Old test | New test | Findings compared |
|---|---|---|---|
| nothing | 5 passed | 5 passed | none in either |
| row level security off on `tenant.files` | all 4 cases fail, 12/12/10/12 findings | same | identical, order included |
| the same, two databases | all 4 fail, 24/24/20/24 | same | identical, order included |
| tenant setting swapped to B for `files` in one statement | all 4 fail, 12/12/14/12, all on `files` | same | identical after masking the random id of tenant B |
| row level security off on all 96 tables | all 4 fail, 1104/1104/908/1104, 96 tables named | same | identical, order included |
| the same, two databases | all 4 fail, 2208/2208/1816/2208 | same | identical, order included |
| `select 1/0` after `begin` for `files` | all 4 fail, "division by zero" | same | same error |

Row level security off on `tenant.files`, before the change:

```
no tenant set, on a fresh connection: 12 findings
  main: tenant.files as client: a read of the whole table gave 2
  main: tenant.files as client: a read of the row of tenant A gave 1
  main: tenant.files as client: read of the row of tenant B gave 1
  main: tenant.files as client: update of the row of tenant B gave 1
  main: tenant.files as client: delete of the row of tenant B gave 1
  main: tenant.files as client: an insert for tenant B answered NaN
  main: tenant.files as migrator: a read of the whole table gave 2
  main: tenant.files as migrator: a read of the row of tenant A gave 1
  main: tenant.files as migrator: read of the row of tenant B gave 1
  main: tenant.files as migrator: update of the row of tenant B gave 1
  main: tenant.files as migrator: delete of the row of tenant B gave 1
  main: tenant.files as migrator: an insert for tenant B answered NaN
no tenant set, on a connection that just served a tenant: 12 findings
  main: tenant.files as client: a read of the whole table gave 2
  main: tenant.files as client: a read of the row of tenant A gave 1
  main: tenant.files as client: read of the row of tenant B gave 1
  main: tenant.files as client: update of the row of tenant B gave 1
  main: tenant.files as client: delete of the row of tenant B gave 1
  main: tenant.files as client: an insert for tenant B answered NaN
  main: tenant.files as migrator: a read of the whole table gave 2
  main: tenant.files as migrator: a read of the row of tenant A gave 1
  main: tenant.files as migrator: read of the row of tenant B gave 1
  main: tenant.files as migrator: update of the row of tenant B gave 1
  main: tenant.files as migrator: delete of the row of tenant B gave 1
  main: tenant.files as migrator: an insert for tenant B answered NaN
tenant A set: 10 findings
  main: tenant.files as client: read of the row of tenant B gave 1
  main: tenant.files as client: update of the row of tenant B gave 1
  main: tenant.files as client: delete of the row of tenant B gave 1
  main: tenant.files as client: an insert for tenant B answered NaN
  main: tenant.files as client: moving a row to tenant B answered NaN
  main: tenant.files as migrator: read of the row of tenant B gave 1
  main: tenant.files as migrator: update of the row of tenant B gave 1
  main: tenant.files as migrator: delete of the row of tenant B gave 1
  main: tenant.files as migrator: an insert for tenant B answered NaN
  main: tenant.files as migrator: moving a row to tenant B answered NaN
a tenant without rows set: 12 findings
  main: tenant.files as client: a read of the whole table gave 2
  main: tenant.files as client: a read of the row of tenant A gave 1
  main: tenant.files as client: read of the row of tenant B gave 1
  main: tenant.files as client: update of the row of tenant B gave 1
  main: tenant.files as client: delete of the row of tenant B gave 1
  main: tenant.files as client: an insert for tenant B answered NaN
  main: tenant.files as migrator: a read of the whole table gave 2
  main: tenant.files as migrator: a read of the row of tenant A gave 1
  main: tenant.files as migrator: read of the row of tenant B gave 1
  main: tenant.files as migrator: update of the row of tenant B gave 1
  main: tenant.files as migrator: delete of the row of tenant B gave 1
  main: tenant.files as migrator: an insert for tenant B answered NaN
```

The same leak, after the change:

```
no tenant set, on a fresh connection: 12 findings
  main: tenant.files as client: a read of the whole table gave 2
  main: tenant.files as client: a read of the row of tenant A gave 1
  main: tenant.files as client: read of the row of tenant B gave 1
  main: tenant.files as client: update of the row of tenant B gave 1
  main: tenant.files as client: delete of the row of tenant B gave 1
  main: tenant.files as client: an insert for tenant B answered NaN
  main: tenant.files as migrator: a read of the whole table gave 2
  main: tenant.files as migrator: a read of the row of tenant A gave 1
  main: tenant.files as migrator: read of the row of tenant B gave 1
  main: tenant.files as migrator: update of the row of tenant B gave 1
  main: tenant.files as migrator: delete of the row of tenant B gave 1
  main: tenant.files as migrator: an insert for tenant B answered NaN
no tenant set, on a connection that just served a tenant: 12 findings
  main: tenant.files as client: a read of the whole table gave 2
  main: tenant.files as client: a read of the row of tenant A gave 1
  main: tenant.files as client: read of the row of tenant B gave 1
  main: tenant.files as client: update of the row of tenant B gave 1
  main: tenant.files as client: delete of the row of tenant B gave 1
  main: tenant.files as client: an insert for tenant B answered NaN
  main: tenant.files as migrator: a read of the whole table gave 2
  main: tenant.files as migrator: a read of the row of tenant A gave 1
  main: tenant.files as migrator: read of the row of tenant B gave 1
  main: tenant.files as migrator: update of the row of tenant B gave 1
  main: tenant.files as migrator: delete of the row of tenant B gave 1
  main: tenant.files as migrator: an insert for tenant B answered NaN
tenant A set: 10 findings
  main: tenant.files as client: read of the row of tenant B gave 1
  main: tenant.files as client: update of the row of tenant B gave 1
  main: tenant.files as client: delete of the row of tenant B gave 1
  main: tenant.files as client: an insert for tenant B answered NaN
  main: tenant.files as client: moving a row to tenant B answered NaN
  main: tenant.files as migrator: read of the row of tenant B gave 1
  main: tenant.files as migrator: update of the row of tenant B gave 1
  main: tenant.files as migrator: delete of the row of tenant B gave 1
  main: tenant.files as migrator: an insert for tenant B answered NaN
  main: tenant.files as migrator: moving a row to tenant B answered NaN
a tenant without rows set: 12 findings
  main: tenant.files as client: a read of the whole table gave 2
  main: tenant.files as client: a read of the row of tenant A gave 1
  main: tenant.files as client: read of the row of tenant B gave 1
  main: tenant.files as client: update of the row of tenant B gave 1
  main: tenant.files as client: delete of the row of tenant B gave 1
  main: tenant.files as client: an insert for tenant B answered NaN
  main: tenant.files as migrator: a read of the whole table gave 2
  main: tenant.files as migrator: a read of the row of tenant A gave 1
  main: tenant.files as migrator: read of the row of tenant B gave 1
  main: tenant.files as migrator: update of the row of tenant B gave 1
  main: tenant.files as migrator: delete of the row of tenant B gave 1
  main: tenant.files as migrator: an insert for tenant B answered NaN
```

("answered NaN" is the old text too: an insert that succeeds returns no count.)

## Done when

- `report-lines.mjs TVSP2S05d 'Cause:' 'Kept:' 'For the chain session:'`: ok.
- `step-files.mjs TVSP2S05d --max-ms 1300 …/sql-isolation.test.ts`: "step-files ok: 1 files, 5 tests (0 skipped) in 8.7 s, ordinary mode"; cases 0.82, 0.76, 0.80, 0.72 s.
- `step-files.mjs TVSP2S05d --split --max-ms 2600 …`: "step-files ok: 1 files, 5 tests (0 skipped) in 23.7 s, split mode"; cases 1.49, 1.28, 1.33, 1.11 s.
- `pnpm test:contract packages/db/test/contract/sql-isolation.test.ts`: 1 file, 5 tests passed.
- `docs/DECISIONS.md` holds the record line with the file's present hash, a334c82d…; only this file's hash changed in `tools/contract-frozen.json`.
- `node tools/verify.mjs --only check`, `--only typecheck`, `--only lint`: exit 0 each.
- `node autobuild/checks/sensitive-k.mjs --always`: exit 0. K1: 0 leaks, 2,510 cases, 96 of 96 tenant tables; K2: 13,003 of 13,003.
- `guards.mjs`, `loosening.mjs`, `scripts.mjs`: ok.
- `node autobuild/checks/clean-db.mjs` ran last: "clean-db: erp_test rebuilt in 3.0 s; tenants 0, 24.7 MB".

The whole `pnpm verify` was not run. Only this one test file changed, so I ran its check, typecheck and lint parts and the test itself, as the brief lists.

For the chain session: (1) The time of a case still grows with every tenant table, now about 2.5 times slower than before. (2) The comment on this file's `ALONE_FILES` entry in `vitest.config.ts` (guarded) still gives the old seconds, 3.7 to 4.1 s in split mode; the entry itself stays. (3) The one split run through `step-files.mjs` passed but ended with vitest's "close timed out after 10000ms … 4 Vite servers". Three split runs of the old file and three of the new one without that script did not show it; the cause was not looked for.

Deviations: none. Statements of one table are not sent together, which the brief allowed: it was not needed.
Skipped: none.
Existing code (rule 14): not searched; this is small glue in a test. No screen was left out (rule 16).
