STATUS: DONE

Step TPERFS05: test-tenant pruning deletes closed test tenants, in local test databases only.

Done when
- `pnpm verify`: exit 0 (`verify: ok`, 782 test files passed, 30,743 tests passed, run after the last code change).
- `pnpm test tools/db`: 4 files, 55 tests passed (the prune file now has 33 tests, global-setup 6). `pnpm test:split tools/db/prune-test-tenants.test.ts`: 33 passed.
- `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` exit 0, last line `prune-test-tenants: deleted 75, failed 0, left 0 closed tenants past the cutoff`. Under `ERP_TEST_ENV=split`: `deleted 0, failed 0, left 0 closed tenants past the cutoff`. This sandbox started with no test databases (no backlog), so I made one of about 1,900 closed tenants with `createTestTenant` and drained it with the same code (see `Limit:`).
- Guard command: a closed tenant made 3 hours old and closed 2 hours ago, then `ADMIN_PLATFORM_DATABASE_URL=postgres://u:p@db.example.invalid/erp pnpm exec tsx tools/db/prune-test-tenants.mjs --all` exit 1, `prune-test-tenants: refused: ADMIN_PLATFORM_DATABASE_URL names the host "db.example.invalid", not a local one`; with `PGHOST=db.example.invalid`: exit 1, `refused: PGHOST is "db.example.invalid", not a local host`. After each, the tenant was still there (count 1); a clean run then deleted it.
- `docs/DECISIONS.md` ends with four `- TPERFS05:` lines.

Path: for each tenant, oldest closed first, in groups of 25: (1) `tenant_fn.purge_tenant` in every tenant database of the target (`tenantDatabases()` of `@erp/db/testing`), as `purgeTenant` does, but over one `erp_admin` connection per database for the whole group, one call per tenant and database; (2) its rows of `jobs.due` and `jobs.failures` in every tenant database by `tenant_id` (local superuser `psql`, one statement per group and database, skipped where the table does not exist); (3) `deleteTenant` of `packages/server-admin/src/procedures/delete.ts`, called by the tool itself (it purges its own database again, removes the object-store prefix, then platform and sign-in rows through `deleteAuthRows`); (4) after that, rows with the tenant's `tenant_id` in `platform` tables that have no foreign key to `platform.tenants` (`platform.service_credits`), read from the catalog. Before (3), a tenant whose `database_id` is not a database of the target is pointed at `main` (its rows are gone already). A tenant that fails is counted and skipped; a failed statement of a group fails that group's tenants; the next run deletes what is left.

Limit: 55,000 ms in the setup (cutoffs: created more than 120 minutes ago, closed more than 60 minutes ago). Measured: 31.8 ms per tenant (200 tenants, one tenant database, including process start), 34 ms per tenant under split (two tenant databases); a first version that opened connections per tenant took 43 ms per tenant. One full `pnpm test` run (782 files) took `erp_test` from 30 to 1,147 tenants, so it leaves about 1,117; 55 s deletes about 1,600, so one run deletes at least what one run leaves. No transaction grouping needed. `--all` has no limit and prints every 1,000 tenants.

Guard: `assertLocalTestDatabases(env)` throws `prune-test-tenants: refused: ...`, deleting nothing, unless: every non-empty variable with `DATABASE_URL` in its name parses with `new URL`, has host `localhost`, `127.0.0.1` or `::1`, no `host`/`hostaddr`/`service`/`servicefile`/`dbname`/`database` parameter, and a database in the list (names with `PLATFORM`: `erp_test`, `erp_test_platform`; names with `TENANT`: `erp_test`, `erp_test_tenant`, `erp_test_tenant_b`; any other name: either list); `PGHOST`/`PGHOSTADDR`, when set, are a local host or start with `/`; `PGSERVICE` and `PGSERVICEFILE` are unset; `APP_ENV`, `VERCEL_ENV` and `NODE_ENV` are not `production`; `FILES_S3_BUCKET` is unset. `deleteClosedTestTenants` runs it on `process.env` as received, fills only unset variables from `localDbEnv(split ? 'split' : 'test')`, runs it again, and checks every `*PLATFORM_DATABASE_URL` names the platform database of the target, all before the first statement; the setup catches a refusal and logs it.

Deviations
- Added to the guard (not in the brief): `NODE_ENV=production`, `FILES_S3_BUCKET`, redirecting URL parameters, the platform-database consistency check.
- Added to the path: repointing a tenant of an unconfigured database id to `main` (tests leave such tenants: `dbflt...`, `rgflt...`; `deleteTenant` fails on them and `left` would never reach 0), and step (4) for `platform.service_credits`, which `deleteTenant` leaves without a foreign key. Both are in `docs/DECISIONS.md`. `packages/` is unchanged (deleting `service_credits` in `deleteTenant` is a product decision for a later step).
- `deleteClosedTestTenants` also takes `groupSize`, `onProgress`, `progressEvery`, `onError` and `clock` (injected clock for the time limit, as `docs/HOWTO.md` asks). `global-setup.mjs` exports `SETUP_DELETE` and `deleteStaleTestTenants`.
- The command without `--all` prints usage and exits 2; `--all` does not close active tenants (the setup does).
- Orphan rows of `platform.databases` that tests create (`created by createTestTenant`) are not removed.

Reused: Node `URL` for parsing, `psql`/`literal` of `tools/db/lib.mjs`, `localDbEnv`, `tenantDatabases`, `withConn` (`@erp/db`), `deleteTenant`; no dependency added, no external code copied. No existing-code search was run: this step is platform tooling, not a generic standard.

Skipped: none.

UI deferred: none (no screen built).
