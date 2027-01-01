STATUS: DONE

# TBLK2S06 · Staff makers, with tenants.all and plans.all

The staff's makers are `packages/server-admin/src/module-views/index.ts`: `staffSqlView`, `customerSqlView`, `staffListView`, `staffOneView` and `customerDb`. They call the makers of `packages/server`, which now take who asks as a value (`Side`), so each maker is written once. The two views are `views.tenants.all` and `views.plans.all`, both with the permission `tenants.read`.

## Done when

1. **The two views beside their twins**: `pnpm test packages/server-admin/test/module-views packages/server-admin/test/coverage.test.ts packages/server-admin/test/gate packages/server-admin/test/audit-usage`: `Test Files 9 passed (9)`, `Tests 79 passed (79)`.
   - `tenants.all`: 160 random rounds, seed 6026, 60 customers, each question paged to its end. Every filter of the twin, alone and together, in five ways of writing it; both orders. Also both orders whole, and each turned around.
   - `plans.all`: the whole list with every page length from 1 up, four plans with the same `sort` among them.
   - Roles, each signed in for real: `owner`, `support`, one with every permission but `tenants.read`, one with that alone. Status as the twin; a refusal is the same body.
   - No session, and a customer's session on the staff host: 401. On the customer's own host both names answer 404, the same as an unknown name.
   - The statement log of `tenants.all` has no `count(` and no `offset`; the same log does find `count(` in `tenants.list`. For `plans.all` see "Deviations".
2. **Unchanged metas; no audit row**: `packages/api-contract-admin/test/views.test.ts` holds the 183 procedures of before, by path, feature and permission, without `effect`. I also compared the contract of `HEAD` with the working tree by a script of its own: the 183 are the same, and two are new. Coverage, gate and audit tests pass (command 1). A call of either view leaves no row in `platform.staff_audit`.
3. **The plan**: in `views.test.ts`, 5,000 customers in a transaction that is rolled back. `explain (format json)` of the view's own statements, first page and a page after row 4,500, by `createdAt` and by `name`, both ways: `tenants_created_idx` or `tenants_name_idx`, the row comparison in `Index Cond`, no `Filter`, no `Sort` of more than a page. With the nulls put at the other end of the order, the test does find a fault.
4. **Checks and the bundle**
   - `pnpm check:imports`: `imports ok: 9143 files, 50826 imports`.
   - `node tools/checks/module-catalogue.mjs`: `module-catalogue ok: 7 names for client, 2 names for staff, as declared`.
   - After `pnpm bundle:report`, `grep -rlE "tenants\.all|plans\.all" apps/client/dist` finds nothing; the same grep for `members.all` finds the client's catalogue.
5. **A view of one customer, on fixture views** (`makers.test.ts`): `customerSqlView` beside `audit.list`, through the real session and gate. Same rows and pages, and the same `staff_access.audit_read` row in the customer's log apart from the procedure's name, one for each request. A malformed id, an unknown customer, a bad cursor, a role without the permission and no session leave no row.

**The other commands of the brief**
- `pnpm test packages/server-admin/test/tenants packages/server-admin/test/plans packages/server-admin/test/staff-roles`: `Test Files 16 passed (16)`, `Tests 754 passed (754)`.
- `pnpm test packages/api-contract-admin packages/module-registry tools/modules packages/server/test/module-views`: `Test Files 16 passed (16)`, `Tests 533 passed (533)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, on the final code. Lint has the 61 warnings and 45 infos it had. `pnpm verify` was not run, as the brief says.

**Wider run.** 73 test files that read the staff contract or list its procedures, in both apps, the isolation suite and `packages/permissions`: 2,069 tests passed. After it one maker test was added. On the final code I also ran the overrides, boundary, tenant-access, assistant, api-contract and i18n suites: 54 files, 2,023 tests passed.

**Faults put in by hand**, six, taken out again: a closed customer's health counted by the filter, `name` without its order, `createdAt` without `notNull`, a view that may write, `plans.all` audited, and a customer's view whose statement names no customer. The last was missed at first, because row-level security kept the other rows out; a test on a table without it was added and finds it.

## What the views leave out

- **`tenants.all`**: the total, `offset`, the reasons of a health state, and the free text search. That search looks inside names, subdomains, hostnames and ids at once; no index serves it, and no filter by one column says it.
- **`plans.all`**: `description`, `sort`, `limits`, the names of the features (`featureCount` has their number) and the text version. It has no filter and no sort, like its twin.
- A page without `limit` has 25 rows; `tenants.list` has 50.

## For the next steps

- **TBLK11**: a page of customers built on `tenants.all` has no search box until a search is designed. The texts of the two views are those of today's pages (`admin:tenantsList.*`, `admin:plansPage.*`); `module-catalogue` fails if one is removed with a page.
- **A later staff view** is audited until it stands in `READ_ONLY_PROCEDURES`. If one is to be audited, its row has no target: `targetOf` reads `tenantId` at the top of the input, and a view has it in `params`.
- **A staff procedure added later** needs a line in `no-record-data.test.ts` and `gate.test.ts`, and none in `packages/api-contract-admin/test/metas.ts`.

## Deviations:

- **`plans.all` does run a `count(`.** It takes its rows from `listPlans`, the function of `plans.list`, which counts the customers of each plan, and today's table shows that number. I read "no `count(`" as meant for `tenants.all`, which the brief says counts nothing.
- **A new option of `sqlView`: `lookups`.** A column added by `finish` could not be filtered by, and `health` has to be. The view now says where the value stands; a comparison becomes the twin's `exists`, and other conditions ask for the value. Tested in `packages/server/test/module-views/sql.test.ts`.
- **A closed customer's health** is shown, but counts as none in a filter. Both are what `tenants.list` does.
- **A database of their own** for both test files, beside the rolled back transaction: `analyze` leaves its figures behind after a rollback, and other tests make customers at the same time.
- **No `recordView` for the staff**: no staff procedure returns records.
- **`sqlView` without a tenant is now an error** where it gave no rows.
- **The group stands in `packages/api-contract-admin/src/views.ts`**, because `contract.ts` is a file there and its other groups lie beside it.
- **`coverage.test.ts` needed no new sample**: the generated input is valid for both views.
- **Files outside "Owns"**: `handler.ts`, `list.ts`, `one.ts`, `sql.ts` of the tenant's makers and `sql.test.ts`; `contract.ts` and `index.ts` of the staff contract, its `contract.test.ts` (the group `views`, and `effect` in a view alone) and the new `test/metas.ts`; the lists in `gate.test.ts` and `no-record-data.test.ts`; `docs/ARCHITECTURE.md`, `docs/DECISIONS.md`.

NOT FROM BLOCKS: none; the step has no screen.

Searched and used (rule 14): nothing here is a generic format or protocol, so no search was made. The makers, the cursor and the filter of the tenant's views, `staffTenantDb` and `listPlans` are reused.

Skipped: none.
