STATUS: DONE

# TS6AS05a · Each database knows its id; the local target `multi`; KDB1 pinned

## Done when

- `pnpm verify` exits 0
  - Ran in full: `verify: pnpm test ok in 650.2 s`, `verify: ok in 650.3 s`, exit 0 (906 files passed, 17 skipped; 32,625 tests passed, 30 skipped).
- `pg_ctlcluster 16 main start; pnpm db:setup && pnpm db:migrate --target multi && pnpm db:migrate --target multi` exits 0; `hosting.settings` reads `main` in `erp_multi_a` and `b` in `erp_multi_b`
  - `db:setup ok: 5 roles, 8 databases`; first run `migrate: ok, 149 file(s) applied`; second run `migrate: ok, 0 file(s) applied` (0.35 s).
  - `psql -d erp_multi_a -c "select value from hosting.settings"` gives `main`; in `erp_multi_b` it gives `b`.
- `pnpm db:migrate && pnpm db:migrate --target split` exits 0
  - Both print `migrate: ok, 0 file(s) applied`. Own ids now stored: erp_dev `main`, erp_test `main`, erp_test_tenant `main`, erp_test_tenant_b `b`.
- `pnpm test packages/db/test/migrate packages/db/test/hosting tools/db` passes
  - `Test Files 14 passed (14)`, `Tests 165 passed (165)`. The global setup logged `tsx packages/db/src/migrate.ts --target multi` / `migrate: ok, 0 file(s) applied`.
- `pnpm test:split packages/db/test/migrate packages/db/test/hosting` passes
  - `Test Files 10 passed (10)`, `Tests 100 passed (100)`.
- `node autobuild/steps/ts6a-checks.mjs nosecret` exits 0
  - `ts6a-checks nosecret: ok`, exit 0.
- `pnpm kpi:k4 --gate` (ran it myself in the background)
  - `K4: 0 failed of 5111 requests (60/s over 85 s …); … target met`, exit 0. The run appended its row to `docs/KPI_LOG.md` and wrote `autobuild/kpi.json`.

How long the new files take (vitest verbose, one run):
- `packages/db/test/migrate/identity.test.ts`: about 0.3 s of tests plus about 1 s for its scratch databases (copies of the template, made in `beforeAll`).
- `packages/db/test/migrate/multi.test.ts`: about 0.23 s.
- `packages/db/test/hosting/round-trips.test.ts`: about 0.02 s of tests plus one test tenant.
- The `multi` migration in the global setup adds about 0.4 s to each run when nothing is new.

## What was built

- `packages/db/src/contract.ts`: `DatabaseIdentityError` (code `DATABASE_IDENTITY`). It is exported from `@erp/db` through the existing `export * from './contract.ts'`, so `index.ts` needed no edit.
- `packages/db/src/migrate.ts`:
  - `assertOneIdPerUrl` runs before any connection is made. When two tenant ids name the same host (any case), port (5432 when left out) and database name, it throws `DatabaseIdentityError`.
  - Each tenant database gets `writeDatabaseIdentity` after its tenant files, still under the migration advisory lock. It runs only when `to_regclass('hosting.settings')` finds the table, does `insert … on conflict do nothing`, then reads the row back. A different value throws "the database at <host>/<name> says it is <a>; this run calls it <b>". The message uses host:port and the database name only; it never contains the user or password.
  - Exported `readDatabaseIdentity(sql, { migrationsDir?, schema? })`, which returns `{ databaseId, pendingTenantMigrations }`.
- `packages/db/src/env.ts`: target `multi` (`erp_multi_platform`, `erp_multi_a` as `main`, `erp_multi_b` as `b`) with the four roles. As with `split`, dispatch has no platform URL. `tools/db/lib.mjs` lists the three databases, so `pnpm db:setup` and `ensure.mjs` create them. `.env.test`, `.env.test.split` and `tenantDatabases()` are unchanged.
- `tools/db/global-setup.mjs`: runs `pnpm db:migrate --target multi` once, after the test target's migration. The reason is recorded in `docs/DECISIONS.md`.
- `packages/db/test/multi.ts`:
  - `multiEnv()` returns `localDbEnv('multi')`. Its first call in a process deletes `Multi test …` tenants created more than an hour ago.
  - `createMultiTenant(env, databaseId)` runs as the migrator in `erp_multi_platform`. It adds the `platform.databases` row of `b` when missing and checks where the tenant was placed.
  - `removeMultiTenant` cleans each tenant database in one transaction: `tenant_fn.purge_tenant`, the `jobs.due` and `jobs.failures` rows, and `hosting.set_state(…, null)`. It then deletes every platform row with a `tenant_id` column (a few passes, for foreign keys) and the tenant row.
- `tools/db/prune-test-tenants.mjs`: where it deletes job rows, it also deletes the tenant's `hosting.tenants` rows of state `active`, when the table exists. A `moved` row is never deleted.
  - `prune-test-tenants.test.ts`: `seedTenant` adds an active hosting row, and `tenantSideRows` counts `hosting.tenants`.
  - A new case: an active row is deleted and a moved row survives the tenant.
- `packages/db/test/hosting/round-trips.test.ts` (KDB1):
  - A module mock of `postgres` hands out the real driver. For each `sql.begin` it records the statements that transaction sends through `unsafe`.
  - After a warm-up, each call must begin exactly one transaction, on the tenant's database. The pinned counts for `client` and `admin` are read = 2 and write = 3 (`begin`/`commit` excluded).
  - A control case shows that one statement more in `fn` counts as one more.
- `packages/db/test/migrate/identity.test.ts` (titles `hosting: 10.`): runs only on its own scratch databases (two template copies and one empty database), dropped in `afterAll`. It covers:
  - one URL under two ids is refused before any connection (an unresolvable host);
  - one database named by URLs that differ in host case, an explicit default port, the user or a parameter is refused;
  - `localhost` versus `127.0.0.1` stops the run after `main` is written, and the exact message has no user or password;
  - a second run with the right ids leaves the row as it is (same value and `updated_at`), and a wrong id never overwrites it;
  - `readDatabaseIdentity` on a full copy, on a copy missing one file and its id, and on a database never migrated.
- `packages/db/test/migrate/multi.test.ts`:
  - `multi` is migrated by the global setup (`main`/`b`, nothing pending);
  - `createMultiTenant` places tenants in `main` and `b`, and `remove()` leaves no platform, hosting or storage row;
  - an unknown id is refused.
- `packages/db/test/migrate/env.test.ts` and `tools/db/local-env.test.ts`: list `multi` with the other targets. They also check that its three databases are separate from those of `test` and `split`, and that `db:setup` creates them.

## Deviations

- Design 2.8 has each test file migrate `multi` in `beforeAll`. Following the brief, the global setup migrates it once per run instead (DECISIONS line).
- `multiEnv()` is async: it waits for the once-per-process removal of stale tenants. `createMultiTenant` returns `{ tenantId, databaseId, remove() }` rather than just the id. Inside a test it registers `remove` with `onTestFinished`; a caller in `beforeAll` calls `remove()` in its `afterAll` (DECISIONS line).
- The two-ids check compares host, port and database name, not the raw text. Node's URL does not lowercase the host of a `postgres:` URL, so comparing the text would let `DB.Example` and `db.example` pass (DECISIONS line).
- The scratch template, and so every copy of it, now holds own id `main`, because the template is built by `migrate()` over the `test` environment. A test that gives a copy another id deletes the row first, as `enter.test.ts` already does (DECISIONS line).
- I added `packages/db/test/migrate/multi.test.ts` to prove the helper's cleanup and the once-per-run migration. It is not under "Owns", but it is a test of this step.

## Skipped

- None. No live check is involved.

## Reuse (rule 14/15)

- No search: this step is platform-specific (tenant routing guard, local targets, test helpers).
- Reused `createScratch`, `dropScratch`, `platformUrlFor` and `superuserSql` from `packages/db/test/registry/scratch.ts`, and `quoteIdent`, `readMigrationFiles` and `databaseName` from `migrate.ts`. No second scratch or URL helper was written.

## UI deferred

- None.
