# Review of TBLK2S03 · sqlView, with audit.entries

One problem found and fixed. It is in a test of this step, not in the product.

1. **High for the build, none for the product. The plan test of `audit.entries` made `packages/db/test/logs/quiet.test.ts` fail.** This is the red first pass of the gate.
   - **Cause.** `sql.test.ts` wrote 100,000 rows into the shared test database, in the parts of eight coming months, and deleted them. Until autovacuum comes by, the pages of those rows stay. The join of the old log with the new one in `auditListQuery` looks into every part for each row of the old log. An empty part costs the planner 0.01, one with such pages about 6. So it took a hash join instead, which reads this month's part in sequence: `audit_log_v2_y2026m12`. The builder had moved the rows out of this month's part to cure the same test, and that made this case.
   - **Shown.** `module-views`, then `quiet.test.ts`, three times: red three times. With `sql.test.ts` alone before it, on a database where `quiet.test.ts` had already run once: red three times out of three, two of them with a temporary copy of `quiet.test.ts` that also printed the plan (removed since). On a new database with `sql.test.ts` first, it was green once.
   - **Not without this step's tests.** `quiet.test.ts` alone, four times in a row on a new database: green each time. So there is no entry in `autobuild/FINDINGS.md`.
   - **Why the repeat was green.** Autovacuum had been at the one of the eight parts I looked at (`y2027m12`) at 16:15:39, two seconds before that lane started. That fits, but I did not see the plan of that run.
   - **Repair.** The plan test has a database of its own, a copy of the scratch template (`scratchDatabases` of `packages/db/test/dated/scratch.ts`), and first asserts that it is there. Its rows, limits and expectations are the same. `quiet.test.ts` is not changed.
   - **After it.** `module-views`, then `quiet.test.ts`, five times: green five times. Both folders in one command, side by side, twice: green. No database is left behind.

Changed: `packages/server/test/module-views/sql.test.ts`, and one line at the end of `docs/DECISIONS.md`. The last deviation in the builder's report and the last TBLK2S03 line of the builder in `docs/DECISIONS.md` describe the earlier cure and no longer hold.

## Checked by reading, no change needed

- **The view beside its twin.** Same source, same condition for the rows of `hiddenFromTenant`, in the statement and before the limit, so neither the length of a page nor `nextCursor` tells of a row left out. Same feature, grant and order. A page behind many hidden rows takes longer, as in the twin; I did not measure time.
- **SQL from a request.** Values go through `bind`, `compileExpr` or `afterSql` as parameters. A fragment is an object with a private member, so no JSON can stand for one. `codeSql` takes any string: it is safe only as long as code gives it constants, as all its uses do now. A reviewer of a later step should look at each new use.
- **The tenant** is always the one of the transaction, in brackets apart from what `where` returns.
- **`is true` taken off** a comparison: only for one that stands by itself under `and`, where null and false both drop the row.
- Hidden columns, the hidden default sort, nulls, `notNull`, money, choices, and the errors at start.
- The deviations of the report, among them the row comparison as a `Filter` on the old table: it has no index over the time, and the twin reads it the same way.
- No frozen contract file, `tblk1.sh` or `tblk2.sh` is changed by the step or by this review. No copied files.

## For later steps

- S04 to S10: a test that writes many rows into a shared table changes the plans of other tests, also after it deleted them. Give it a database of its own, as here.
- A param given to `bind` as `int`, `date` or `timestamptz` is not checked there: a value PostgreSQL cannot read ends in a failed statement. `audit.entries` binds none.

## Commands, on the final code

- `pnpm test packages/server/test/module-views packages/db/test/logs`: 10 files, 140 passed, twice
- `pnpm test packages/db/test/logs packages/db/test/write-path`, the two audit procedure files and `tools/test/vitest-projects.test.ts`: 13 files, 224 passed
- `pnpm test packages/api-contract packages/module-registry tools/modules packages/server/test/billing-stage packages/server/test/assistant`: 60 files, 2298 passed
- the three `isolation/procedures*.test.ts` and `isolation/audit-log.test.ts`: 4 files, 1310 passed
- `module-catalogue.mjs`, `assistant-actions.mjs`, `log-tables.mjs`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each
- Not run: `pnpm verify`, as the brief says. There was no `.tmp/tblk2/verify-TBLK2S03.log` to look at.
- The local database `erp_test` was emptied several times for these runs, with the repository's own `rebuildGrown`.
