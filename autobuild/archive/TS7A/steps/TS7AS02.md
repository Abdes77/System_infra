# TS7AS02 · Schema `standby`, the table list and the configuration

## Outcome

The databases carry what the standby needs (a replicated heartbeat and a per-side role, design 3.1),
the tool knows exactly which tables it copies and refuses tables it cannot copy safely (KSB4), and one
loader turns the environment into pairs of primary and standby without ever printing a URL or a
password (KSB5's first part). Every later command builds on these three pieces.

## Read

- `docs/design/part-31.md` sections 2.2, 3.1 (the exact SQL), 4.1, 5.1
- `tools/backup/run.mjs` (`cleaner`, `parseDatabases`, the private `secretsOf`) and
  `tools/backup/restore.mjs` (exported `secretsOf`, `cleanError`, `tableCounts`, `TABLES`)
- `packages/db/src/migrate.ts` (`assertDirectUrl`, `databaseName`) and `packages/db/src/env.ts`
  (`loadDbEnv`: `platformUrl`, `tenantUrls` keyed `main` and lowercased ids)
- `packages/db/src/tenant-tables.ts` header and `packages/db/test/tenant-tables.test.ts` (scope: schema
  `tenant` only); `packages/db/src/testing.ts` (`tenantDatabases`, `withConn`)
- `docs/HOWTO.md` section "Add a migration"

## Owns

- `packages/db/migrations/platform/3100_standby.sql`, `packages/db/migrations/tenant/3101_standby.sql`
- `tools/standby/tables.mjs`, `tools/standby/config.mjs`, `tools/standby/secrets.mjs` (new)
- `tools/standby/test/tables.test.ts` (KSB4), `config.test.ts`, `no-leak.test.ts` (all fast)
- `tools/backup/run.mjs`: only an optional label argument of `parseDatabases` (default
  `BACKUP_DATABASES`, so the backup tests stay unchanged)
- `docs/DECISIONS.md`: new lines at its end

## Do not change

- Every other migration file; `packages/db/test/contract/**`, `docs/contracts/**` (frozen; the catalog,
  client-role and isolation tests must pass unchanged); `tools/backup/test/**`.
- `.env.example` and the documents: TS7AS13 adds the variables.

## Interfaces

- Migrations: design 3.1's statements, the same in both files, each idempotent (platform and tenant
  share one database at launch). No grant to an application role. One deviation: `standby.beat()` gets
  `set search_path = pg_catalog, standby, pg_temp` (QSEC1.3: a definer's search path ends with
  `pg_temp`; `packages/db/test/security/definer-functions.test.ts` checks it); a DECISIONS line says so.
- `tables.mjs`: `STANDBY_SKIP` (`[{ name, reason }]`, design 2.2: `meta.schema_migrations`,
  `standby.state`, `pgboss.*`, `jobs.due`, `jobs.workers`, each with its reason); `standbyTables(sql)`:
  sorted `schema.table` of every ordinary and partitioned table that is not a partition, outside the
  system schemas, minus `STANDBY_SKIP` (absent names ignored); `checkPublishable(sql)`: the listed
  tables without a primary key and without `replica identity full`, and unlogged ones (logical
  replication cannot publish them); `tableDigests(sql, tables)`: per table the row count and 16 bucket
  sums (bucket by a hash of the primary key's text, sum of `hashtextextended(row::text, 0)`), read with
  `row_security = off` (the caller connects as a `BYPASSRLS` role: `erp_migrator` is bound by forced row
  security and would see no tenant rows). Part 30's verification sums are not in main (the TS6 tracks
  are not merged): write this one plain function; for counts reuse `tableCounts` where it fits.
- `config.mjs`: `loadStandbyConfig(env)` returns `{ pairs, lagLimitSeconds, sequenceMargin,
  heartbeatUrl, hostingRegion, clean }`, `pairs` empty when `STANDBY_URLS` is unset or empty (CI passes
  an unset secret as an empty string). Each pair: `{ name, primaryUrl (migrator), standbyUrl
  (migrator), replicatorUrl (erp_replicator at the standby), sourceUrl (erp_replicator at the primary
  as the standby reaches it; may be absent: only `init` and the watcher's beat need it, through
  `requireSource(pair)`) }`. Rules (design 4.1): the maps `STANDBY_URLS`, `STANDBY_REPLICATOR_URLS`,
  `STANDBY_SOURCE_URLS` in the `name=url` form (reuse `parseDatabases` with the variable's name as its
  label); primaries from `loadDbEnv('migrator', env)`: `platform`, `main`, and each other tenant id
  lowercased with `_` written `-`; when the platform URL and `main` name the same database (host, port,
  database), only `main` exists and `platform` is refused with that reason; names
  `^[a-z0-9][a-z0-9-]*$`; every URL direct (`assertDirectUrl`); with `STANDBY_URLS` set, every primary
  of the environment must have a pair and a replicator URL, and no name may lack a primary (all or
  nothing: TS7AS04 migrates the standbys as one environment mirroring the primaries');
  `STANDBY_LAG_LIMIT_SECONDS` (default 60), `STANDBY_SEQUENCE_MARGIN` (1000) positive integers.
  `standbyEnv(config)`: the `MIGRATOR_PLATFORM_DATABASE_URL` / `MIGRATOR_TENANT_DATABASE_URL[_<ID>]`
  variables of the standbys, mirroring the primary layout. Errors are `StandbyConfigError`, already clean.
- `secrets.mjs`: `standbyCleaner(env)`: a `cleaner` (reused from `tools/backup/run.mjs`) over the
  `secretsOf` (reused from `tools/backup/restore.mjs`) of every value of `STANDBY_*_URLS`, `SWITCH_*`,
  the database URL variables, `VERCEL_TOKEN`, and `STANDBY_HEARTBEAT_URL` (`{ address: true }`);
  `cleanError(e, clean)` for `StandbyError`. A thin module: never a third copy of `secretsOf`.

## The tenant-table manifest (TRST1) and the frozen tests

`standby.heartbeat` and `standby.state` are one-row bookkeeping tables in their own schema, without
`tenant_id`; they are not tenant tables. `TENANT_TABLES` and `packages/db/test/tenant-tables.test.ts`
cover schema `tenant` only, as do `rls-catalog.test.ts` and `sql-isolation.test.ts`, and K1 counts
tenant tables of schema `tenant`: no manifest entry, no `tenant_fn.protect`. `client-role.test.ts` sees
no grant (the schema has no default privileges; `beat()` is revoked from `public`). Write one
DECISIONS line saying this, and prove it with the commands below.

## Track rules (every TS7A step)

- Work with targeted `pnpm test <paths>` and `pnpm typecheck`; run `pnpm verify` once at the end, in the
  background with its output in `.tmp/verify.log`, waiting with sleeps of at most about 9 minutes (verify
  takes about 800 s, longer than one shell call). Reviewers do the same.
- Fast tests reach a refused address as `127.0.0.1:1`; an unresolvable host (`*.invalid`) only in
  `no-leak.slow.test.ts` if it can stall; inject `connect_timeout` of at most 2 s and short heartbeat
  limits. `no-leak.test.ts` stays under 20 s in all; report its duration from `.tmp/verify/vitest.json`.
- `pg_ctlcluster 16 main start` before any database command; `pnpm db:setup` when a role is missing.
- Reuse before port: DECISIONS lines `- TS7AS02: reuse existing <thing> instead of port (<why>)` for
  the secret cleaning, `parseDatabases`, `tableCounts`, `assertDirectUrl` and `loadDbEnv`. A duplicate of
  existing code is a MUST finding for the reviewer.
- These tests are fast (`*.test.ts`, shared test databases, no private cluster). Verify runs at about
  800 s of 1,000 s: report the seconds they add; near the limit run
  `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` first. Never raise a limit or loosen a test.
- No credential value in the repository: the no-leak marker password is made at run time.

## Tests

- `tables.test.ts` (KSB4): the shared test databases are not scanned (other verify files create keyless
  scratch tables there at the same time). The catalog assertions run on a database made with
  `createFromScratchTemplate` of `@erp/db/testing` (fully migrated, dropped afterwards; under
  `pnpm test:split` also one per kind, restricted to the schemas the migration files create): every table
  is either listed or matched by a skip entry with a non-empty reason; no partition is listed (the hash
  parts of schema `tenant_part` are not, their parents `tenant.records_v2` and `tenant.record_index_v2`
  are); `checkPublishable` returns nothing. Synthetic cases in that scratch database (or in a transaction
  rolled back): a table without a key is reported, the same with `replica identity full` is not, a
  partition is not listed, an absent skip name is ignored. In the same scratch database: `erp_client`,
  `erp_admin` and `erp_dispatch` have no `USAGE` on schema `standby`, no privilege on
  `standby.heartbeat` or `standby.state`, no `EXECUTE` on `standby.beat()` (Q31.1).
- `config.test.ts`: each rule above, including the one-database case, split names, a pooler URL, a bad
  name, a missing replicator URL, a name without a primary, an empty `STANDBY_URLS`.
- `no-leak.test.ts`: every error of `loadStandbyConfig` and every line through `standbyCleaner`, with a
  run-time marker password in each map and in the database URLs: no marker and no `postgres://` text in
  any message. Later steps add their commands to this file.

## Done when

- `pnpm verify` exits 0.
- `pnpm test tools/standby/test` and `ERP_TEST_ENV=split pnpm test tools/standby/test/tables.test.ts` pass.
- `pnpm db:migrate` runs twice on each of the targets `dev`, `test`, `split` and exits 0 each time.
- `pnpm check:migrations` exits 0; `pnpm test packages/db/test/security/definer-functions.test.ts packages/server/test/isolation/definer-temp-types.test.ts` passes.
- `pnpm test:contract packages/db/test/contract/rls-catalog.test.ts packages/db/test/contract/client-role.test.ts packages/db/test/contract/sql-isolation.test.ts`
  and `pnpm test packages/db/test/tenant-tables.test.ts tools/backup` pass unchanged.
- `pnpm kpi:k4 --gate` exits 0 (the track adds migrations).
- `docs/DECISIONS.md` has the reuse lines and the manifest line.

## Out of scope

Roles, set-up and sync (TS7AS03); the `standby:*` scripts; `.env.example` (TS7AS13).
