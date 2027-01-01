# TBLK2S06 · Staff makers, with tenants.all and plans.all

## Outcome

The staff app has the same makers over the platform's tables, with the staff permission of the procedure each view stands for, and the customers and the plans are its first views. No staff procedure of today changes in anything.

## Read

- autobuild/SPEC.md Q60.26, Q60.27 and "Corrections", 10, 11; docs/design/part-60.md section 4.2 (last paragraphs), 5 point 2
- packages/api-contract-admin/src/{meta,contract,index}.ts, src/modules/index.ts, test/contract.test.ts; tools/modules/catalogue.ts lines 40 to 60 and 130 to 150
- packages/server-admin/src/{gate,audit,keyset}.ts, src/procedures/{base,index,tenants,plans}.ts; test/coverage.test.ts, test/gate, test/tenants/list.test.ts
- packages/server/src/module-views and the reports of S02 to S05; packages/server/package.json `exports`

## Owns

- packages/api-contract-admin/src/meta.ts, src/contract/views.ts or the place the package's order asks for, src/modules/{tenants,plans,index}.ts, test/views.test.ts (new), `src/modules/catalogue.json` (by the command)
- packages/server-admin/src/module-views/ (new), src/procedures/views/ (new), its line in procedures/index.ts, two names in `READ_ONLY_PROCEDURES`, the samples of test/coverage.test.ts; packages/server-admin/test/module-views/ (new)
- what packages/server must export of its makers (one subpath `./module-views`), so that nothing is copied; package.json lines and pnpm-lock.yaml

### Added after TBLK2S01 and TBLK2S02

- `viewInput` (isolation inputs, TBLK2S01) throws when a param of the view is not named: name every param, with `null` for one that is not used. No tsconfig includes `packages/server/test`, so types there are not checked: prove by running, not with `@ts-expect-error`.
- `makeCursor` takes the stored values by the type of the column, a time with six decimals: a time read in milliseconds needs three zeros added, else it throws. A choice is carried as its value.
- An atom with `cast: 'bigint'` or `'int'` over a number column first refuses a fraction or a number too large as `invalid_cursor`, and so does `viewId` with an `idCast` other than `text`; otherwise a changed cursor ends in a failed statement. A null for a `notNull` column is `invalid_cursor` already.
- `readQuery` reads only cursors whose keys are the sort columns. A list with its own `order(row)`, or a view that carries the store's cursor, calls it without `cursor` and reads that with `decodeCursor(cursor, query.q, keys, { id })` and a check of its own on the keys, or adds an option to `readQuery`.
- Filter with `rowFilter(query.type, query.filter, scope)`, never with `evaluator` itself, which takes a column named `createdAt` or `version` for the value of a record.
- `makeCursor` takes any printable id, but `readQuery` takes back only a UUID unless `id: viewId` is given: the test of every maker reads a second page.

### Added after TBLK2S03

- `can` is a record of functions, `{ 'members.remove': (ctx, row) => boolean }`, so that its names are checked when the server starts.
- A new module's texts need a line in `packages/i18n/test/i18n.test.ts`; a new exported function of `@erp/db` one in `packages/db/test/write-path/exports.test.ts`.
- A test that writes many rows into a shared table changes the plans of other tests, also after it deleted them: give it a database of its own, as the plan test of `packages/server/test/module-views/sql.test.ts` does.
- The statement of a view is made inside `sqlView`, which always names the tenant and reads through `ctx.db`. The staff maker needs that inner `read` taken out with the tenant optional for staff only; `sqlView` itself keeps refusing to work without one.

### Added after TBLK2S04

- `rowAnswers` and `refusing` in `packages/server/src/module-views/handler.ts` serve a new maker; `load` also gets `asked`, the limit and cursor as sent. Every maker runs in `mapped` of `packages/server/src/auth/refusals.ts`.
- A column absent from a row means "hidden from you". A value that there is none of is `null`.
- `plans.all` can order by a value that is no column: a row of `load` may hold more than a `ViewRow`, for `order` alone. `order` gives finite numbers only: `NaN` or infinity breaks the page that ends on such a row.
- An own order uses the option `ownOrder` of `readQuery`; two ways of ordering in one view are an error at start.

### Added after TBLK2S05

- `rowAnswers` takes `can` alone and gives `hiddenOf(names)`. `preparedRowsHandler` serves a maker that has to read something to know what is hidden.

## Do not change

- any call of `adminProcedure`, any permission, role or answer of a staff procedure of today; packages/api-contract; apps/**; docs/contracts/**; packages/*/test/contract/**; TBLK1* files, tblk1.sh, tblk2.sh

## Interfaces

- `AdminMeta.effect?: ProcedureEffect`. `adminProcedure(permission)` stays as it is and sets none; `staffViewProcedure(permission, spec)` sets `effect: 'read'` and the input and output of S01. The catalogue refuses a staff entry without an effect already: that stays.
- A test compares the meta of every staff procedure that is no view with the list as it is today (path, feature, permission, no `effect`): none differs.
- The makers wrap those of `packages/server` with the platform's connection (`authDb('admin')`) and no tenant condition; the way a statement is made exists once. A staff view that names a customer opens the customer's data as its twin opens it and leaves the same audit row: none of the first two does, so prove it on a fixture view.
- A staff view is never in the client's catalogue and never on a tenant's host.

| View | Twin | Permission | Columns |
| --- | --- | --- | --- |
| `tenants.all` (`sqlView`) | `tenants.list` | `tenants.read` | `name`, `createdAt` (sort; indexes `tenants_name_idx`, `tenants_created_idx`), `subdomain`, `status`, `planKey`, `region`, `databaseId`, `health` (filter where the twin filters), `lastActiveDay` |
| `plans.all` (`listView`) | `plans.list` | `tenants.read` | id is the plan's key; the plan's columns a table shows; no `version` |

- `tenants.all` counts nothing. `health` and the last active day are looked up after the page is cut, as the twin does; a filter by health goes the twin's way. The twin's free text search is a filter by name that uses the same index, or is left out and named.
- **Order**: `name` has `order: lower(t.name)` with no collation added and is `notNull`; `createdAt` is `notNull` (S03). So the statements sort as the twin's do (`t.created_at desc, t.id desc`; `lower(t.name), t.id`), the position is a row comparison, and the cursor carries what is compared, the name in lower case. `plans.all`: `order` by the plan's `sort`, then its key, as the twin.

## Done when

- packages/server-admin/test/module-views: both views beside their twins (every filter, both orders, pages to the end, at least 100 rounds), each staff role with and without the permission, no session, a tenant's session on the staff host; the statement log holds no `count(`
- the test of the unchanged metas; coverage, gate and audit tests pass with the two new names; calling a view leaves no staff audit row, as its twin
- `explain (format json)` of the first and a late page in both orders, on at least 5,000 tenants made in a transaction of the test that is rolled back, read by the test: the named index, the cursor's row comparison in its `Index Cond`, no `Sort` of more than a page
- `pnpm check:imports`, `node tools/checks/module-catalogue.mjs` pass; neither name of a staff view is in the client's bundle (`grep` in apps/client/dist after `pnpm bundle:report`)

## Commands

While you build, run only this step's tests, one part at a time or two side by side with `VITEST_MAX_WORKERS=1` each (four CPUs; a test near its 5 s fails under more):

- `pnpm test packages/server-admin/test/module-views packages/server-admin/test/coverage.test.ts packages/server-admin/test/gate packages/server-admin/test/audit-usage`
- `pnpm test packages/server-admin/test/tenants packages/server-admin/test/plans packages/server-admin/test/staff-roles`
- `pnpm test packages/api-contract-admin packages/module-registry tools/modules packages/server/test/module-views`

Never together: two commands of the browser stack, two that write `apps/client/dist` (`pnpm bundle:report`, `pnpm kpi:k6`), two `node tools/verify.mjs --only ...` (each empties `.tmp/verify`). `pg_ctlcluster 16 main start` first if PostgreSQL is down. A command that may take over nine minutes: `bash autobuild/steps/tblk2.sh run <name> '<command>'`, started once; end your turn rather than ask again and again.

Last, when every code file is final, run every command named under "Done when" once more, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn. **You do not run `pnpm verify`.** This step's code is in the one whole run of TBLK2S08 (order 1214): it comes after the review of TBLK2S08, on GitHub or in a worktree here. A red one costs hours, so look beyond your own package first: `grep -rl` who imports or lists what you changed, and run those tests too. Never raise a limit, and never skip, loosen or repeat less of a test or a check.
A line the gate looks for in the report starts at the first column, without markup.
## For the reviewer

You did not see the work. Compare the meta of all staff procedures before and after by a script of your own. Can a role without `tenants.read` get a row, a name or a number? Is any maker written twice?
**You never run the full verify and never wait for one**; this step has none of its own.
If you changed a file: this step's tests, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` in turn until they pass.

## Out of scope

- The staff app's own runtime and pages (TBLK11).
