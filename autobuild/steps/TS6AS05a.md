# TS6AS05a · Each database knows its id; the local target `multi`; KDB1 pinned

## Outcome

Two ids that point at one database, or a URL pasted under the wrong id, stop `pnpm db:migrate`
before any request can be routed wrongly, and every later test of the track has two tenant
databases in plain `pnpm test`.

- `packages/db/src/migrate.ts` (design part 30, 2.5): `migrate()` refuses at once, with
  `DatabaseIdentityError`, a run in which two ids name the same URL. After the tenant migrations
  of each tenant database, when `hosting.settings` exists (`to_regclass`; the fixture folders of
  the migration tests have no such table), it runs `insert into hosting.settings (key, value)
  values ('database_id', $1) on conflict do nothing` and reads the row back; a different value
  stops the run with `DatabaseIdentityError`: "the database at <host>/<name> says it is <a>; this
  run calls it <b>" (host and database name from the URL, never the user or password). The value
  is never changed by code. `DatabaseIdentityError` is a class in contract.ts (exported). Export
  from migrate.ts the read that TS6AS08 reuses: `readDatabaseIdentity(sql)` → `{ databaseId:
  string | null, pendingTenantMigrations: string[] }` (the own id, and the tenant files of this
  build not yet applied there).
- Target `multi` (design 2.8): `dbTargets` and `localDbEnv('multi')` in packages/db/src/env.ts
  (`erp_multi_platform`; `erp_multi_a` as `main`; `erp_multi_b` as `b`; four roles, dispatch
  without a platform URL, as `split`), and the three databases in `databases` of
  tools/db/lib.mjs, so `pnpm db:setup` and tools/db/ensure.mjs (run by `pnpm verify`) create them.
  `.env.test`, `.env.test.split` and `tenantDatabases()` do not change (tenancy §9).
- **Migrated once per run**: tools/db/global-setup.mjs runs `pnpm db:migrate --target multi` after
  the test target's migration (a second or so when nothing is new), so no test file migrates it;
  record the reason in docs/DECISIONS.md (docs/HOWTO.md "Keep pnpm verify under its limit" asks
  for one).
- `packages/db/test/multi.ts`: `multiEnv()` returns `localDbEnv('multi')` and, once per process,
  deletes `multi` test tenants created more than an hour ago (platform rows and their tenant rows
  through `tenant_fn.purge_tenant`); `createMultiTenant(env, databaseId)` inserts a tenant (and the
  `platform.databases` row of `b` when missing, as `createTestTenant` does) in
  `erp_multi_platform` as the migrator, registers its own cleanup (`onTestFinished` or a returned
  `remove()`), and returns its id.
- tools/db/prune-test-tenants.mjs: where it deletes the job rows of the tenants it deletes, it also
  deletes their `hosting.tenants` rows of state `active` (never `moved`), when the table exists;
  with its test (tools/db/prune-test-tenants.test.ts).
- `packages/db/test/hosting/round-trips.test.ts` (KDB1): counts the statements one read and one
  write transaction send (`getTenantDb(...).read(fn)` and `runWriteTransaction(db, fn)` of
  packages/db/src/tenant-db.ts, each with an `fn` that sends nothing), besides `begin` and
  `commit`, for `client` and `admin`, on a tenant of the test target, and pins today's numbers
  (two for a read, three for a write as of this writing: pin what the code really sends). Count
  on the client side (a module mock of `postgres` that delegates to the real driver and counts the
  transaction's `unsafe` calls), so other connections are never counted. TS6AS06 may not change
  this file.

## Read

- docs/design/part-30.md 2.5, 2.8, 5.1 case 10, 9 (KDB1)
- packages/db/src/migrate.ts, packages/db/src/env.ts, tools/db/lib.mjs lines 1-30, tools/db/global-setup.mjs lines 240-260, tools/db/prune-test-tenants.mjs lines 180-200
- tools/db/local-env.test.ts, packages/db/test/migrate/env.test.ts, packages/db/test/migrate/support.ts
- packages/db/src/tenant-db.ts `inTenantTransaction`, packages/db/src/testing.ts `createTestTenant`, `createFromScratchTemplate`

## Owns

- packages/db/src/migrate.ts, packages/db/src/env.ts, packages/db/src/contract.ts (`DatabaseIdentityError`), packages/db/src/index.ts
- tools/db/lib.mjs (`databases`), tools/db/global-setup.mjs (the one migration run), tools/db/prune-test-tenants.mjs and its test
- packages/db/test/multi.ts, packages/db/test/migrate/identity.test.ts, packages/db/test/hosting/round-trips.test.ts (new)
- packages/db/test/migrate/env.test.ts, tools/db/local-env.test.ts (only where they list the targets)

## Do not change

- packages/db/test/contract/**, .env.test, .env.test.split, packages/db/migrations/**
- packages/db/src/tenant-db.ts (the KDB1 baseline is what it sends today)

## Tests (fast)

- identity.test.ts (titles start `hosting: 10.`) runs **only on scratch databases** (template
  copies or databases it creates), dropped in `afterAll`; never on `multi`, `erp_test` or the
  split databases, which other files use at the same time. Cases: two ids naming one URL stop the
  run before any connection; two ids naming one database through two URL forms (`localhost`,
  `127.0.0.1`) stop it with `DatabaseIdentityError` after the first id is written; the message
  names host, database name and both ids and holds no password; a second run with the right ids
  leaves the row as it is; `readDatabaseIdentity` gives the own id and the pending files.
- Passwords are the local ones; nosecret accepts only `erp_<role>_local`, `local_superuser_pw`
  and placeholders in a committed URL. Report the wall time of your new files.

## Done when

- `pnpm verify` exits 0
- `pg_ctlcluster 16 main start; pnpm db:setup && pnpm db:migrate --target multi && pnpm db:migrate --target multi` exits 0; `hosting.settings` reads `main` in `erp_multi_a` and `b` in `erp_multi_b`
- `pnpm db:migrate && pnpm db:migrate --target split` exits 0
- `pnpm test packages/db/test/migrate packages/db/test/hosting tools/db` passes (the narrowest run; the gate runs `pnpm verify`)
- `pnpm test:split packages/db/test/migrate packages/db/test/hosting` passes
- `node autobuild/steps/ts6a-checks.mjs nosecret` exits 0
- the gate also runs `pnpm kpi:k4 --gate` (the runner changed); run it yourself in the background

## Out of scope

Registry rows as migration targets (`--all`, TS6B); the hosting call in the app (TS6AS06).

## Review (independent, Opus at high; owed a Fable second look)

Check: the identity row is written only after the tenant migrations and never overwritten; two
ids on one database cannot pass; the error names no password; target `multi` is isolated from the
other targets and migrated once per run; the round-trips count is honest (it counts only the
transaction under test and would fail with one more); cleanup leaves no tenant behind. Run the
narrowest tests yourself and say which. A duplicate of existing code is a MUST finding.
