# TPERFS05 · Test-tenant pruning deletes closed test tenants, in local test databases only

## Outcome

The local test database stops growing. Today `tools/db/prune-test-tenants.mjs` only closes the
tenants earlier test runs left; nothing ever deletes them, so `erp_test` reached 74,209 tenants,
tests that walk all tenants slowed `pnpm verify` and `packages/db/test/reserved-subdomains.test.ts`
timed out (`autobuild/FINDINGS.md`, 10 and 11 December 2026). After this step the pruning also
**deletes** closed test tenants with their rows in every tenant table, through the deletion path
the product already has, and it can never run against anything but a local test database
(QPERF.4 of `autobuild/SPEC.md`). This step runs first in the track, so every later step's tests
run on a database that no longer carries the backlog.

**What to build** (in `tools/db/prune-test-tenants.mjs`, `tools/db/global-setup.mjs`, their tests):

1. **Closing stays as it is**: `pruneTestTenants(database, olderThanMinutes)` keeps its name,
   arguments, result and behaviour (the existing test file is its specification).
2. **Deleting.** A new exported function `deleteClosedTestTenants(options)` deletes tenants of
   the test platform database whose `status` is `closed`, whose `closed_at` is older than
   `closedMinutes` (default 5) and whose `created_at` is older than `createdMinutes` (default 0),
   oldest first, within `timeLimitMs` (default none), and returns `{ deleted, failed, left }`
   (`left`: closed tenants past both cutoffs still there). Never an active tenant, never one
   inside a cutoff. For each tenant, in this order:
   1. `tenant_fn.purge_tenant` in **every** tenant database of the test target, as `purgeTenant`
      of `packages/db/src/testing.ts` does over `tenantDatabases()` (it walks every table of the
      schema `tenant`; never a hand-written list of tenant tables). `deleteTenant` alone purges
      only the tenant's own database (`purgeTenantData`), which is why this comes first.
   2. The tenant's rows of `jobs.due` and `jobs.failures` in every tenant database, by
      `tenant_id` (where the table exists): they carry `tenant_id`, and neither `purge_tenant`
      nor `deleteTenant` removes them. This is the one hand-written delete allowed.
   3. Its platform and sign-in rows through `deleteTenant` of
      `packages/server-admin/src/procedures/delete.ts` (it also empties the tenant's prefix of the
      local object store). If the tool cannot call it (say why in the report and in
      `docs/DECISIONS.md`), delete in the same order it does, and let test c prove that nothing
      is left.
   A tenant that fails to delete is skipped and counted; the others go on; a second run deletes
   what the first left (safe to run again).
3. **Only local test databases.** An exported guard `assertLocalTestDatabases(env)` throws,
   deleting nothing, unless all of this holds:
   - the platform database is `erp_test` or `erp_test_platform`, and every tenant database is
     `erp_test`, `erp_test_tenant` or `erp_test_tenant_b`;
   - every variable of `env` whose name contains `DATABASE_URL`, and every URL the deletion
     will use, parses (`new URL`) with the host `localhost`, `127.0.0.1` or `::1` and a database
     of that list;
   - `PGHOST` and `PGHOSTADDR`, when set, are `localhost`, `127.0.0.1`, `::1` or a socket path
     (starting with `/`), and `PGSERVICE` and `PGSERVICEFILE` are not set (`psql` of
     `tools/db/lib.mjs` follows them);
   - `APP_ENV` and `VERCEL_ENV` are not `production`.
   The message starts with `prune-test-tenants: refused`. Where the URLs come from: the guard
   first runs on the environment **as the process received it**, before anything is filled in;
   then only the variables that are unset are filled from
   `localDbEnv(process.env.ERP_TEST_ENV === 'split' ? 'split' : 'test')` (`packages/db/src/env.ts`;
   `tenantDatabases()` and `deleteTenant` read the URLs of the environment and would otherwise
   fall back to `erp_dev`); then the guard runs again on the final URLs. Both happen before the
   first statement, in the command and in the setup.
4. **Bounded in the test setup.** `tools/db/global-setup.mjs` calls the delete after the close,
   with a time limit and the **long cutoffs**: created more than 2 hours ago and closed more
   than 60 minutes ago, so a suite that is still running never loses a tenant. It provides the
   count as `staleTenantsDeleted` (beside `staleTenantsClosed`). Measure on this machine how
   long one tenant takes and how many tenants one `pnpm test` run leaves; choose the limit so
   that one run deletes at least what one run leaves, at most 60 seconds (if that is not enough,
   group several tenants into one transaction, still one `purge_tenant` call per tenant, and say
   what you measured). A failed or refused delete never fails the test run: it is logged and the
   run goes on. The 5-minute cutoff is only for the explicit command below.
5. **A command for a backlog.** `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` (also under
   `ERP_TEST_ENV=split`) deletes with the 5-minute cutoff and no time limit, prints progress every
   1,000 tenants, and ends with one line `prune-test-tenants: deleted <n>, failed <f>, left <m>
   closed tenants past the cutoff`; exit 1 when `m` or `f` is not 0, or when the guard refused.

**Drain the backlog before you finish.** First measure: delete 200 tenants with a time-limited
call and note milliseconds per tenant (write it into the report line `Limit:` as `<n> ms per
tenant` before anything else). Then run `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` in
the background (`> .tmp/tperf-prune.log 2>&1`), waited for with a few blocking waits of up to
9 minutes (never many short polls), until its last line says `failed 0, left 0`. Do the same for
`ERP_TEST_ENV=split`. The gate runs the command again with a limit of two hours.

**Tests** (`tools/db/prune-test-tenants.test.ts` gains cases; `tools/db/global-setup.test.ts` if
the setup's shape is tested there):

- a. A tenant made with `createTestTenant`, given rows in several tenant tables (a record, a
  configuration, an org unit), closed and moved past the cutoff, is gone after the delete: no row
  in `platform.tenants`.
- b. For that tenant, no table of the schema `tenant` in any tenant database of the target holds
  a row with its `tenant_id` (the tables are read from the catalog, not listed by hand), and no
  row of `jobs.due` or `jobs.failures` names it.
- c. No table of the schemas `platform` and `auth` of the platform database with a `tenant_id`
  column (read from the catalog), and no row of `auth.organization`, `auth.member`,
  `auth.invitation`, `auth.session` or `auth.subscription`, names it.
- d. A tenant closed just now, an active tenant and a second closed-and-old tenant that the limit
  did not reach are untouched, and another tenant's rows are counted before and after: the same.
  With the setup's cutoffs, a tenant closed 30 minutes ago and a tenant created 90 minutes ago
  (closed 70 minutes ago) are untouched, and both go with the 5-minute cutoff of `--all`.
- e. The guard: a hosted host in any `*DATABASE_URL*` variable, a database name outside the
  list, a URL that does not parse, `PGHOST` or `PGHOSTADDR` set to a hosted host, `PGSERVICE` or
  `PGSERVICEFILE` set, `APP_ENV=production`, each refuse and delete nothing (the old tenant of
  the case is still there afterwards); a hosted URL that is set in the environment as received
  refuses although `localDbEnv` would have given a local one.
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
  `tools/db/global-setup.mjs` (`pruneTestPointers`), `tools/db/lib.mjs` (`psql`)
- `packages/server-admin/src/procedures/delete.ts` (`deleteTenant`),
  `packages/server-admin/src/auth/tenant-data.ts` (`deleteAuthRows`); `packages/db/src/tenant-db.ts`
  (`purgeTenantData`), `packages/db/src/testing.ts` (`purgeTenant`, `tenantDatabases`,
  `createTestTenant`), `packages/db/src/env.ts` (`localDbEnv`, `commandEnv`; `tools/seed/index.mjs`
  shows how a tool imports it); `packages/db/migrations/tenant/0003_purge_tenant.sql`,
  `packages/db/migrations/tenant/0201_jobs_tables.sql` (`jobs.due`, `jobs.failures`)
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

- Provides: `deleteClosedTestTenants` and `assertLocalTestDatabases` (exported from
  `tools/db/prune-test-tenants.mjs`), the `--all` command, `staleTenantsDeleted`. TPERFS06 runs
  the tests and the command again; TPERFS07 documents them.

## Done when

- `pnpm verify` exits 0.
- `pnpm test tools/db` passes, and `pnpm test:split tools/db/prune-test-tenants.test.ts` passes
  (the split target has three databases).
- `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` exits 0 and its last line ends with
  `failed 0, left 0 closed tenants past the cutoff` (the backlog is drained).
- With `ADMIN_PLATFORM_DATABASE_URL=postgres://u:p@db.example.invalid/erp`, or with
  `PGHOST=db.example.invalid`, in the environment the same command exits 1 with
  `prune-test-tenants: refused` and deletes nothing: the gate first makes a closed tenant two
  hours old and checks it is still there afterwards.
- The report has the lines `Path:` (how tenant rows, job rows and platform rows are deleted, in
  which order), `Limit:` (the time limit and the measurement: `<n> ms per tenant`, tenants one run
  leaves) and `Guard:` (the exact rule).
- `docs/DECISIONS.md` ends with your `- TPERFS05:` lines.

## Out of scope

- Tests that walk every tenant and their time limits (other tracks' files); the staff procedure
  `tenants.delete` and `purge_tenant` themselves; hosted databases; documents (TPERFS07); any
  screen (builder rule 16).
