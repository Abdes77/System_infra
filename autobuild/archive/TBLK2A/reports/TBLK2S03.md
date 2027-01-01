STATUS: DONE

# TBLK2S03 · sqlView, with audit.entries

## Done when

1. **sql.test.ts on a fixture table**: `pnpm test packages/server/test/module-views`: `Test Files 4 passed (4)`, `Tests 93 passed (93)`.
   - A temporary table on one connection, made and dropped by the test. It has no row-level security, so only the statement keeps the other tenant's rows out.
   - The ten types a view can sort by, each nullable and `notNull`, and a column with its own `order`: both directions alone, and 80 random pairs of one and of both directions. Each list is paged to its end and compared with an order worked out in the test.
   - Also: equal values, a row added and one removed between two pages, a hidden default sort (order by id, `k: []` in the decoded cursor), params, filters and cursors with quotes and SQL words, ids that are no UUID on a second page, and the errors at start.
2. **twins.test.ts**, same command: 240 random rounds, seed 6023. People: admin, a role with `manageMembers` alone, a role without the grant, a support session for the admin and one for a member without the grant. Also the whole log page by page, the same upwards, the feature off and no session.
3. **A customer with the old table alone, one with both tables**: the two workspaces of twins.test.ts. The test first counts the rows in each table.
4. **The plan**: in sql.test.ts, `explain (analyze, format json)` of the view's own statement, 100,000 rows of one tenant, first and 1,000th page, both directions, and a filter by time. The test puts a `nulls last` back, and the long form of the position, and asks that both are found. See the first two deviations for what it leaves out.
5. **No migration.** `audit_log_v2_at_idx` serves both directions; `tenant/6000` stays free.
6. **The suites named in S01, and the checks**
   - `pnpm test packages/api-contract packages/module-registry tools/modules packages/server/test/billing-stage packages/server/test/assistant`: `Test Files 60 passed (60)`, `Tests 2298 passed (2298)`.
   - `pnpm test` of the three `isolation/procedures*.test.ts` and `isolation/audit-log.test.ts`: `Test Files 4 passed (4)`, `Tests 1310 passed (1310)`.
   - `pnpm test packages/db/test/write-path packages/db/test/logs packages/server/test/procedures/audit.test.ts packages/server/test/procedures/audit-export.test.ts`: `Test Files 12 passed (12)`, `Tests 130 passed (130)`.
   - `module-catalogue ok: 1 names for client, 0 names for staff, as declared`; `assistant-actions ok: 347 procedures have a row`; `log-tables ok: 9621 files`.
   - `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code. Lint has the 61 warnings and 45 infos of the base log. `pnpm verify` was not run, as the brief says.

**Wider run.** 236 test files found by a search for users of what changed: 8,787 of 8,788 tests passed. The one failure was real: `packages/db/test/write-path/exports.test.ts` lists every function `@erp/db` exports, and `auditRowStaffNames` was new. It is added there with its review line, and that folder passes. The 236 files were not run again as a whole; after that run only this list and one new test in `reader.test.ts` changed.

**Faults put in by hand**, each found by these tests and taken out again: the hidden rows not left out, `at` without `notNull`, `is true` kept around a comparison, no tenant condition, a hidden default sort refused instead of dropped.

**Seen once, cause not proven.** `packages/server-admin/test/lifecycle/export.test.ts`, "removes the upload and the partial file when staff cancel it while it runs", failed once (`running` for `cancelled`) in a run of 52 files. It passed three times alone and once more with its whole folder. It cancels an export while it runs, and this step changes nothing it calls that I know of. Look here first if it is red in the whole run.

## What the view leaves out

- `detail` (brief, "Corrections", 6) and `actorStaffId`, which the brief's columns do not name. The name of the staff member is there.
- A page without `limit` has 25 rows; `audit.list` has 50.
- `at` is the only sort. A late page costs what the first does in the new table. For a customer with rows in the **old** table every page reads and sorts all of those rows, as `audit.list` does today; `pnpm db:logs` ends that.
- A filter by person, action or kind has no index of its own, as in the twin: a rare value reads far.

## For the next steps

- **S04, S05**: `rowsHandler(spec, { hidden, can, hiddenDefault, id }, load)` in `handler.ts` reads the query, maps the errors and checks each value against its field type. `load` gives `{ rows, nextCursor, truncated? }`. It serves kind `rows` only; `oneView` needs its own beside it.
- **S06**: the statement is made inside `sqlView`, which always names the tenant and reads through `ctx.db`. The staff maker needs that inner `read` taken out with the tenant optional.
- **S04 to S06**: `can` is `{ 'members.remove': (ctx, row) => boolean }`. A new module's texts need a line in `packages/i18n/test/i18n.test.ts`, and a new function of `@erp/db` one in `exports.test.ts`.
- **S10**: a filter by time starts in the index at its time.

## Deviations:

- **The old table in the plan test.** The statement always reads `tenant.audit_log` too. It has only its primary key, so there the cursor's row comparison is a `Filter`, against the letter of "in no `Filter`". The test holds the new log to the rule, and asks that the old table and the lookup of twins give no row for this tenant.
- **Parts without a row of the tenant** are not held to the index: the planner may read an empty part whole. The test fails if such a part gives a row.
- **`can` is a record of functions**, not `can(ctx, row)`: the names a function returns cannot be checked when the server starts.
- **More members than the brief names**: `currency` (money), `idType`, `tenantId` (a `from` with joins), and a type for each `bind`.
- **`is true` is taken off** a comparison that stands by itself in a filter; otherwise a filter by time reads every newer row.
- **Files outside "Owns"**: `packages/records/src/query.ts` exports `utcText`; `packages/module-registry/src/index.ts` exports `auditEntries`; `packages/db/src/logs.ts` has a second export, `auditRowStaffNames`, because `finish` gets only the ids of the page; the two lists in the tests of i18n and `@erp/db`; a test in `reader.test.ts`.
- **A row whose version 7 id is over a day away from its time** is missed by the twin's date filter and found by the view's. `newId()` and `now()` make no such row; it showed only in a wrong fixture, which was corrected.
- **The plan test's rows lie in the coming months.** In this month's part, repeated runs left so much space in the index that `packages/db/test/logs/quiet.test.ts` got another plan and failed. I compacted those tables in the local test database, and it passes with this step's tests run before it.

NOT FROM BLOCKS: none; the step has no screen.

Searched and used (rule 14): nothing here is a generic format or protocol, so no search was made; the cursor, the filter and the time format of `@erp/records` are reused.

Skipped: none.
