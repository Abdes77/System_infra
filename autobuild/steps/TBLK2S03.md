# TBLK2S03 · sqlView, with audit.entries

## Outcome

A module's own table becomes a view with one call, and the audit log is the first: the same rows as `audit.list` gives the same person, in pages that stay fast at a million rows.

## Read

- autobuild/SPEC.md Q60.22, Q60.27 and "Corrections", 2 to 6; docs/design/part-60.md section 4.2 (makers), 5
- packages/db/src/logs.ts lines 70 to 90 and 510 to 792 (`AUDIT_LOG_SOURCE`, `hiddenFromTenant`, `auditListQuery`, `readAuditPage`, `auditStaffNames`); packages/server/src/procedures/audit.ts from line 330; packages/api-contract/src/contract/audit.ts
- packages/db/migrations/tenant/1121_audit_log_v2.sql, 1123_dated_parts.sql; packages/db/test/logs/{reader,source}.test.ts; tools/checks/log-tables.mjs
- what S01 and S02 built: their reports, packages/server/src/module-views, packages/server/test/module-views

## Owns

- packages/server/src/module-views/{sql,handler}.ts; packages/server/test/module-views/{sql,twins}.test.ts and support.ts (new)
- a named export in packages/db/src/logs.ts for the view's source and its narrowing (no table name leaves that file), exported from packages/db/src/index.ts
- packages/module-registry/src/modules/audit.ts, packages/server/src/procedures/views/audit.ts and the other places of a view

### Added after TBLK2S01 and TBLK2S02

- `docs/ARCHITECTURE.md`, section 10: one row for each new view (group `views`). `contract.test.ts` of the API contract compares the contract with that table and is red without it. (Found in TBLK2S01.)
- `viewInput` (isolation inputs, TBLK2S01) throws when a param of the view is not named: name every param, with `null` for one that is not used. No tsconfig includes `packages/server/test`, so types there are not checked: prove by running, not with `@ts-expect-error`.
- `makeCursor` takes the stored values by the type of the column, a time with six decimals: a time read in milliseconds needs three zeros added, else it throws. A choice is carried as its value.
- An atom with `cast: 'bigint'` or `'int'` over a number column first refuses a fraction or a number too large as `invalid_cursor`, and so does `viewId` with an `idCast` other than `text`; otherwise a changed cursor ends in a failed statement. A null for a `notNull` column is `invalid_cursor` already.
- `makeCursor` takes any printable id, but `readQuery` takes back only a UUID unless `id: viewId` is given: the test of every maker reads a second page.

## Do not change

- `audit.list`, its statements and answers; packages/server-admin; docs/contracts/**; packages/*/test/contract/**; TBLK1* files, tblk1.sh, tblk2.sh

## Interfaces

`sqlView(spec, { from, columns, id, version?, where?, hidden?, can?, finish? })` gives the handler. `from`, `id` and each column's `sql` are SQL fragments written in code and marked by a type that no string of a request has; `where(ctx, params, bind)` returns a fragment and binds values with `bind`; nothing else reaches the text.

- Runs in `t.db.read` (`getTenantDb`), always with `tenant_id = $…` of the request; the tenant is never read from `params`.
- A column is `{ sql, notNull?, order? }`. `notNull: true`: the database allows no null there (its `not null`, named in a comment); then the statement has no `nulls` clause and no branch for null. A null found there in a page is thrown as a fault of the code. `order` is a fragment of its own that is sorted by, compared and carried by the cursor in place of `sql`, with the collation it brings (`lower(t.name)`): nothing is added to it.
- Order: the sort columns; without `order`, text with `und-x-icu`; `nulls last` in both directions where null is possible; money by currency then amount (as `list` does); then the id in the direction of the last sort column. Why it matters: PostgreSQL uses an index only for exactly its own order. `at desc nulls last` over the index `(tenant_id, at, id)`, and `lower(name) collate "und-x-icu"` over one on `lower(name)`, sort every row of the customer.
- The position after the cursor is the row comparison of S02 wherever every sort column is `notNull` and the directions are equal. A view over a table that grows without end has its default sort on such a column with an index over (tenant, column, id); any other sort it allows is named in the report with what a late page costs.
- `limit + 1` rows, no `count`, no offset. A time in the cursor has six decimals.
- `hidden(ctx)`: names of columns this person may not see; they are not selected, stand in `hidden`, and S02 refuses them.
- `can(ctx, row)`: operations possible now. A name that is no operation of the view's module throws when the server starts.
- `finish(tx, rows)`: adds columns read by the page's ids in the same transaction; such a column may have neither `sort` nor `filter` in the spec, or the maker throws at start.
- One `handler.ts` for all makers: reads the query (S02), maps the store's and the maker's refusals to the contract's errors, and gives values in the form of the record store for each field type.

**`audit.entries`**: feature `audit.log`, grant `manageMembers`, as `audit.list`. Columns: `at` (dateTime, `notNull`; sort, filter), `actorUserId` (user; filter), `staffName` (text, from `auditStaffNames` in `finish`), `action`, `objectKind` (text; filter), `objectId`, `requestId` (text). Param `staffOnly` (yes or no, optional). `detail` is left out ("Corrections", 6): name it in the report. Default order `at` descending. The rows of `hiddenFromTenant` are left out in the statement. In the assistant its row is `never`, as its twin's.

**The places of a new view** (all in this step, or the main tests go red): its spec in `packages/module-registry/src/modules/<module>.ts` with its line in `index.ts`; its procedure in `packages/api-contract/src/contract/views.ts`; its handler in `packages/server/src/procedures/views/<module>.ts`; its isolation input (made by the helper of S01) in `packages/server/test/isolation-inputs/views.ts`; its row in `packages/server/src/assistant/rules/views.ts`, of the class of its twin; English texts of its labels in `packages/i18n/locales/en.json`, in the module's own namespace (`ar-XB.json` as the repository makes it); `pnpm modules:catalogue`. No new feature key and no `publicApi`.

## Done when

- sql.test.ts on a fixture table of the test (made and dropped by it): both directions, nulls, `notNull` and `order` columns, two sort columns of one and of both directions, a hidden default sort (order by id, nothing of it in the decoded cursor), equal values, every field type a view can sort, a row added and one removed between two pages, parameters with quotes and SQL words, the two errors at start
- twins.test.ts, the shape every later step adds to: for random people (admin, a role without the grant, a support session), filters and pages, `audit.entries` and `audit.list` give the same rows in the same order and the same values, or the same refusal; seeded, at least 200 rounds for this view
- a customer whose log is only in the old table and one with both get what `audit.list` gives
- `explain (format json)` of the view's own statement, the first and the 1,000th page, both directions, on at least 100,000 rows of one tenant, read by the test and not by eye: every scan of the log is on `audit_log_v2_at_idx` or the index of a part that belongs to it; on the late page the cursor's row comparison stands in its `Index Cond` and in no `Filter`; no `Sort` node takes more than a page. The test fails with a `nulls last` put back
- no migration, or, if this proves one is needed, `tenant/6000` by docs/HOWTO.md, additive, applied twice
- the suites named in S01 pass with the new view; `node tools/checks/module-catalogue.mjs`, `assistant-actions.mjs`, `log-tables.mjs` pass

## Commands

While you build, run only this step's tests, one part at a time or two side by side with `VITEST_MAX_WORKERS=1` each (four CPUs; a test near its 5 s fails under more):

- `pnpm test packages/server/test/module-views`
- `pnpm test packages/db/test/logs packages/server/test/procedures/audit.test.ts packages/server/test/procedures/audit-export.test.ts`
- `pnpm test packages/api-contract packages/module-registry tools/modules packages/server/test/billing-stage packages/server/test/assistant`
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/isolation/procedures-2.test.ts packages/server/test/isolation/procedures-valid.test.ts packages/server/test/isolation/audit-log.test.ts`

Never together: two commands of the browser stack, two that write `apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`). `pg_ctlcluster 16 main start` first if PostgreSQL is down. A command that may take over nine minutes: `bash autobuild/steps/tblk2.sh run <name> '<command>'`, started once; end your turn rather than ask again and again.

Last, when every code file is final, run every command named under "Done when" once more, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn. **You do not run `pnpm verify`.** The one whole run of this group of steps comes after this step's gate, on GitHub or in a worktree here, and the step does not end before it is green. A red one costs hours, so look beyond your own package first: `grep -rl` who imports or lists what you changed, and run those tests too. Never raise a limit, and never skip, loosen or repeat less of a test or a check.
A line the gate looks for in the report starts at the first column, without markup.
## For the reviewer

You did not see the work. Read the view beside its twin, line by line. Does the length of a page, `nextCursor` or the time of an answer tell of a row that is left out? Can any string of the request become SQL?
**You never run the full verify and never wait for one.** Is there a log `.tmp/tblk2/verify-TBLK2S03.log` that has ended (`grep -aE '^VERIFY-END| FAIL '` in it) and is red, repair the cause, also when it lies in an earlier step of the group, prove it with the test that failed and say so. Is there none, the run comes on the code as you leave it.
If you changed a file: this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass.

## Out of scope

- The staff log and `sqlView` over the platform schema (S06), speed at 1,000,000 rows (S10).
