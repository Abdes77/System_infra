# TBLK2S06 · Review

One problem found and fixed.

## Found and changed

1. **Low, wrong rows: a list with the column beside a constant.** A filter on `health` such as `{op: 'in', left: {value: 'ok'}, right: [{field: 'health'}, {value: 'ok'}]}` is true for every customer, because the constant equals itself. `sqlView` put any condition with one looked-up column inside an `exists`, so customers without a health state were left out. The same filter inside an `or` gave them. The filter language allows this form; no screen writes it.
   - `packages/server/src/module-views/sql.ts`, `columnAlone`: a constant on the left of a list with more than one entry now asks for the value itself, not the `exists`.
   - `packages/server/test/module-views/sql.test.ts`: two cases added. With the old code the test fails (two rows for four).

## Checked, nothing to change

- **Metas of all staff procedures**, by a script of my own over the contract of `6315d14191` and the one of now: 183 before, 185 now. None of the 183 differs in its meta, input or output. New are `views.plans.all` and `views.tenants.all`.
- **A role without `tenants.read`**: the gate reads the permission from the meta and answers 403 before any handler runs. The tests hold the refusal to the letter against the twin's, with real sign-ins. No session, or a customer's session on the staff host, gives 401; on a customer's host the names are 404.
- **No maker is written twice**: `packages/server-admin/src/module-views/index.ts` only says who asks and which database is opened. `sqlView` of the tenant always names the tenant, and now throws without one.
- **A view of one customer** goes through `staffTenantDb` after the same checks as `audit.list`, so with the same row in the customer's log and none for a refused question.
- **`tenants.all` beside `tenants.list`**: order, cursor, the health filter (active customers only), the last active day. The indexes named are those of migrations 1100 and 1101.
- **The deviations of the builder's report**: `plans.all` does run a `count(`, through `listPlans`. The brief forbids counting for `tenants.all` alone, and its "Done when" says "the statement log holds no `count(`" without naming a view. I accept the builder's reading: the number is one `plans.list` gives today.
- **Tests**: they compare with the twins, read real plans and check that they can fail. None was weakened.
- No frozen contract file, `tblk1.sh` or `tblk2.sh` was changed. No file was copied from elsewhere.

## Run after the change

- `pnpm test packages/server/test/module-views`: 6 files, 204 tests passed.
- `pnpm test packages/server-admin/test/module-views packages/server-admin/test/coverage.test.ts packages/server-admin/test/gate packages/server-admin/test/audit-usage`: 9 files, 79 tests passed.
- `pnpm test packages/server-admin/test/tenants packages/server-admin/test/plans packages/server-admin/test/staff-roles packages/api-contract-admin packages/module-registry tools/modules`: 26 files, 1,083 tests passed.
- `pnpm check:imports` and `node tools/checks/module-catalogue.mjs`: ok.
- `pnpm bundle:report`, then `grep` in `apps/client/dist`: neither staff name is there; `members.all` is, so the search works.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm verify` was not run, as the brief says.
