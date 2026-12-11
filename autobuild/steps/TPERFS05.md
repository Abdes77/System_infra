# TPERFS05 · Test-tenant pruning deletes closed test tenants, in local test databases only

## Outcome

The local test database stops growing. Today `tools/db/prune-test-tenants.mjs` only closes the
tenants earlier test runs left; nothing ever deletes them, so `erp_test` reached 74,209 tenants,
tests that walk all tenants slowed `pnpm verify` and `packages/db/test/reserved-subdomains.test.ts`
timed out (`autobuild/FINDINGS.md`, 10 and 11 December 2026). After this step the pruning also
**deletes** closed test tenants with their rows in every tenant table, through the deletion path
the product already has, and it can never run against anything but a local test database
(QPERF.4 of `autobuild/SPEC.md`).

**What to build** (in `tools/db/prune-test-tenants.mjs`, `tools/db/global-setup.mjs`, their tests):

1. **Closing stays as it is**: `pruneTestTenants(database, olderThanMinutes)` keeps its name,
   arguments, result and behaviour (the existing test file is its specification).
2. **Deleting.** A new exported function deletes tenants of the test platform database whose
   `status` is `closed` and whose `closed_at` is older than a cutoff (default 5 minutes), oldest
   first, and returns how many it deleted and how many past the cutoff are left. Never an active
   tenant, never one closed more recently.
   - The tenant's rows in its tenant database(s) go through `tenant_fn.purge_tenant` (it walks
     every table of the schema `tenant`), in every tenant database of the test target, as
     `purgeTenant` of `packages/db/src/testing.ts` and `purgeTenantData` of `@erp/db` do. Never a
     hand-written list of tenant tables.
   - Its platform and sign-in rows go as `deleteTenant` of
     `packages/server-admin/src/procedures/delete.ts` removes them. Call that function if the
     tool can (it also empties the tenant's prefix of the local object store); if it cannot (say
     why in the report and in `docs/DECISIONS.md`), delete in the same order, and let test c below
     prove that nothing is left.
   - A tenant that fails to delete is skipped and counted; the others go on; a second run
     deletes what the first left (safe to run again).
3. **Only local test databases.** Before the first statement, a guard (exported, tested) throws,
   deleting nothing, unless all of this holds: the platform database is `erp_test` or
   `erp_test_platform` and every tenant database is `erp_test`, `erp_test_tenant` or
   `erp_test_tenant_b`; every variable of the process environment whose name contains
   `DATABASE_URL` and every URL the deletion will use parses (`new URL`) with the host
   `localhost`, `127.0.0.1` or `::1` and a database of that list; `APP_ENV` and `VERCEL_ENV` are
   not `production`. The message starts with `prune-test-tenants: refused`.
4. **Bounded in the test setup.** `tools/db/global-setup.mjs` calls the delete after the close,
   with a time limit, and provides the count as `staleTenantsDeleted` (beside
   `staleTenantsClosed`). Measure on this machine how long one tenant takes and how many tenants
   one `pnpm test` run leaves; choose the limit so that one run deletes at least what one run
   leaves, at most 60 seconds (if that is not enough, group several tenants into one
   transaction, still one `purge_tenant` call per tenant, and say what you measured). A failed
   delete never fails the test run: it is logged and the run goes on.
5. **A command for a backlog.** `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` (also under
   `ERP_TEST_ENV=split`) deletes without the time limit, prints progress every 1,000 tenants, and
   ends with one line `prune-test-tenants: deleted <n>, failed <f>, left <m> closed tenants past
   the cutoff`; exit 1 when `m` or `f` is not 0, or when the guard refused.

**Tests** (`tools/db/prune-test-tenants.test.ts` gains cases; `tools/db/global-setup.test.ts` if
the setup's shape is tested there):

- a. A tenant made with `createTestTenant`, given rows in several tenant tables (a record, a
  configuration, an org unit), closed and moved past the cutoff, is gone after the delete: no row
  in `platform.tenants`.
- b. For that tenant, no table of the schema `tenant` in any tenant database of the target holds
  a row with its `tenant_id` (the tables are read from the catalog, not listed by hand).
- c. No table of the platform database with a `tenant_id` column, and no row of
  `auth.organization`, `auth.member`, `auth.invitation`, `auth.session` or `auth.subscription`,
  names it.
- d. A tenant closed just now, an active tenant and a second closed-and-old tenant that the limit
  did not reach are untouched, and another tenant's rows are counted before and after: the same.
- e. The guard: a hosted host in any `*DATABASE_URL*` variable, a database name outside the
  list, a URL that does not parse, `APP_ENV=production`, each refuse and delete nothing (the old
  tenant of the case is still there afterwards).
- f. A second run deletes nothing more and reports 0 failed; the time limit stops a run and the
  next one continues.
- The existing cases pass unchanged in meaning (the `staleTenantsClosed` case stays).

Builder rule 14 of `autobuild/RULES.md` (use existing code): parse URLs with Node's `URL`, never
by hand; reach the database as `tools/db/lib.mjs` (`psql`) or `@erp/db` already do; add no
dependency. Say in the report what you reused.

## Read

- `autobuild/SPEC.md` (QPERF.4); `autobuild/FINDINGS.md` (the rows of 10 and 11 December 2026 on
  test tenants)
- `tools/db/prune-test-tenants.mjs`, `tools/db/prune-test-tenants.test.ts`,
  `tools/db/global-setup.mjs`, `tools/db/lib.mjs`
- `packages/server-admin/src/procedures/delete.ts`, `packages/server-admin/src/auth/tenant-data.ts`
  (`deleteAuthRows`); `packages/db/src/tenant-db.ts` (`purgeTenantData`),
  `packages/db/src/testing.ts` (`purgeTenant`, `tenantDatabases`, `createTestTenant`),
  `packages/db/src/env.ts` (`localDbEnv`, `commandEnv`);
  `packages/db/migrations/tenant/0003_purge_tenant.sql`
- `docs/HOWTO.md` "Write a test that runs beside the whole suite"

## Owns

- `tools/db/prune-test-tenants.mjs`, `tools/db/prune-test-tenants.test.ts`,
  `tools/db/global-setup.mjs`, `tools/db/global-setup.test.ts`
- `docs/DECISIONS.md`: lines `- TPERFS05: …` at the end (the path used, the limit and the
  measurement behind it)

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: `packages/` and `apps/`
  (the product's deletion path is used, not changed; no migration), frozen contract files,
  `e2e/`, `templates/`, `tools/kpi`, `tools/perf`, `tools/rehearse`. The databases `erp_dev`,
  `erp_e2e`, `erp_perf`, `erp_rehearsal` and `erp_jobs_kpi` are never pruned.

## Interfaces

- Provides: the delete function and the guard (exported from `tools/db/prune-test-tenants.mjs`),
  the `--all` command, `staleTenantsDeleted`. TPERFS06 runs the tests and the command again;
  TPERFS07 documents them.

## Done when

- `pnpm verify` exits 0.
- `pnpm test tools/db` passes, and `pnpm test:split tools/db/prune-test-tenants.test.ts` passes
  (the split target has three databases).
- `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` exits 0 and its last line ends with
  `failed 0, left 0 closed tenants past the cutoff`.
- With `ADMIN_PLATFORM_DATABASE_URL=postgres://u:p@db.example.invalid/erp` in the environment the
  same command exits 1 with `prune-test-tenants: refused` and deletes nothing.
- The report has the lines `Path:` (how tenant rows and platform rows are deleted), `Limit:`
  (the time limit and the measurement: milliseconds per tenant, tenants one run leaves) and
  `Guard:` (the exact rule).
- `docs/DECISIONS.md` ends with your `- TPERFS05:` lines.

## Out of scope

- Tests that walk every tenant and their time limits (other tracks' files); the staff procedure
  `tenants.delete` and `purge_tenant` themselves; hosted databases; documents (TPERFS07); any
  screen (builder rule 16).
