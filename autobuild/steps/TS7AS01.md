# TS7AS01 · Private PostgreSQL clusters for the standby tests

## Outcome

Every later step of this track tests replication between two real PostgreSQL 16 servers. The shared
local cluster cannot do it (`wal_level = replica`, and a restart would disturb every other test), so
this step gives the track private, throwaway clusters started and removed by the tests themselves
(design 2.11), and a helper that starts a migrated primary-and-standby pair. Nothing of the shared
cluster changes. Missing binaries are a failure that names `PG_BINDIR`, never a skip.

## Read

- `docs/design/part-31.md` sections 2.3 (the roles and their attributes), 2.11, 4.1 (variable names)
- `tools/db/lib.mjs` (`roles` with the local passwords, `hasCommand`, `root`) and `tools/db/setup.mjs`
  (the attributes `pnpm db:setup` gives each role)
- `packages/db/src/migrate.ts` (`migrate(options)`: `env`, `log`) and `packages/db/src/env.ts`
  (`loadDbEnv`: the variable names `MIGRATOR_PLATFORM_DATABASE_URL`, `<ROLE>_TENANT_DATABASE_URL`, ...)
- `vitest.config.ts`, the lines on `skipSlow` (`*.slow.test.ts`, `ERP_SLOW_TESTS`)

## Owns

- `tools/standby/pg-local.mjs` (new), `tools/standby/test/support.ts` (new),
  `tools/standby/test/pg-local.test.ts` (new, fast), `tools/standby/test/pg-local.slow.test.ts` (new)
- `docs/DECISIONS.md`: new lines at its end

## Do not change

- `vitest.config.ts`, `tools/verify.mjs`, `tools/verify-run.mjs`, `.github/**`: the slow-test rule and
  the gate stay as they are. `tools/db/**`: imported, not changed.

## Interfaces (provided to every later step)

`tools/standby/pg-local.mjs`:
- `findBinDir(env = process.env)`: `PG_BINDIR`, else `pg_config --bindir`, else
  `/usr/lib/postgresql/16/bin`; the first folder holding `initdb`, `pg_ctl` and `postgres` of major
  version 16. None: throws an Error whose message names `PG_BINDIR`, `pg_config --bindir` and the
  default folder.
- `startCluster(options?)` resolves to `{ port, dir, url(db, role), createDatabase(db), query(db, sql),
  stop(), kill(), restart() }`:
  - An owner file (this process's pid and start time) is written into `.tmp/standby/<random>/` before
    `initdb`; `initdb` into `.tmp/standby/<random>/data` (repository root; the folder name must contain
    `.tmp/standby/` so the leftover checks find it). When the process is root, `initdb`, `pg_ctl` and
    `postgres` refuse root, so every start, stop, kill and restart runs through `runuser -u postgres --`;
    the data folder is owned by `postgres` with mode 0700. Directly otherwise;
    `--auth-local=trust --auth-host=scram-sha-256` (a non-superuser subscription owner must
    authenticate by password); started with `pg_ctl -w` on a free port (on "could not bind" or "Address
    already in use" it retries with a new port, at most 5 tries), `listen_addresses=127.0.0.1`,
    `wal_level=logical`, `max_replication_slots=10`, `max_wal_senders=10`, the socket in the cluster's
    folder, its log in the cluster's folder.
  - Roles: those of `pnpm db:setup` (`erp_migrator`, `erp_client`, `erp_admin`, `erp_dispatch`) with
    the same attributes and the local passwords of `tools/db/lib.mjs`; `erp_replicator` with the union
    of design 2.3's two sides (a cluster is primary in one test and standby in the next): `LOGIN
    REPLICATION BYPASSRLS`, member of `pg_read_all_data`, `pg_write_all_data`, `pg_create_subscription`,
    `pg_monitor`; `erp_backup` (`LOGIN BYPASSRLS`, `pg_read_all_data`); `erp_migrator` member of
    `pg_signal_backend`. Passwords of `erp_replicator` and `erp_backup` are made at run time, or given by
    `options.passwords` (a later no-leak test passes a marker).
  - `createDatabase(db)`: owner `erp_migrator`, `CREATE` on it granted to `erp_replicator`.
  - `url(db, role)` (`migrator`, `client`, `admin`, `dispatch`, `replicator`, `backup`):
    `postgres://erp_<role>:<password>@127.0.0.1:<port>/<db>`. `query(db, sql)`: as the cluster's
    superuser over the socket (for tests that change attributes or hold locks).
  - `kill()` is `pg_ctl stop -m immediate` and keeps the folder (the loss of a region); `restart()`
    starts a killed or stopped cluster again on the same port; `stop()` stops it and removes its folder,
    also after `kill()`, and is idempotent.
  - Every started cluster is remembered; `stopAll()` stops them, and a synchronous `process.on('exit')`
    handler stops the remembered ones. At start, a sweep looks only at folders under `.tmp/standby` whose
    owner pid is dead: it stops any server still running there (immediate stop through `runuser`, or the
    pid of `postmaster.pid`), then removes the folder. A folder of a live owner (a parallel test worker,
    or a killed cluster waiting for `restart()`) is never touched.
  - `passwords` in the options covers every role (TS7AS11 passes a marker as `erp_migrator`'s too).
- `waitFor(condition, { timeoutMs, intervalMs, label })`: polls until the condition holds or the
  deadline passes (then throws naming the label). Every later replication wait uses it, never a fixed
  sleep, so the slow files can run in parallel workers.
- `startPair(options?)`: clusters `a` (primary) and `b` (standby), database `erp` on each (platform and
  tenant data in one database, the launch layout), both migrated with `migrate({ env, log })` of
  `@erp/db`; on a failure half-way it stops what it started; returns `{ a, b, primaryEnv, standbyEnv, standbyVars, stop() }`. `primaryEnv` and
  `standbyEnv` hold the `MIGRATOR_`, `CLIENT_`, `ADMIN_` platform and tenant URL variables of that side;
  `standbyVars` holds `STANDBY_URLS=main=<b migrator>`, `STANDBY_REPLICATOR_URLS=main=<b replicator>`,
  `STANDBY_SOURCE_URLS=main=<a replicator>` (design 4.1). TS7AS10's rehearsal uses it too, so it lives
  here, not in the test folder.
- `tools/standby/test/support.ts`: Vitest glue only: `usePair()`/`useCluster()` (start in `beforeAll`, stop and `stopAll()` in `afterAll`).

## Track rules (every TS7A step)

- Work with targeted `pnpm test <paths>` and `pnpm typecheck`; run `pnpm verify` once at the end, in the
  background with its output in `.tmp/verify.log`, waiting with sleeps of at most about 9 minutes (verify
  takes about 800 s, longer than one shell call). Reviewers do the same.
- `pg_ctlcluster 16 main start` before any database command.
- Reuse before port: reuse or extend what main has; each reuse gets a DECISIONS line
  `- TS7AS01: reuse existing <thing> instead of port (<why>)`. A duplicate is a MUST finding.
- Cluster tests are `*.slow.test.ts` (out of verify; `ERP_SLOW_TESTS=1`; acceptance suite `standby`).
  Verify runs at about 800 s of 1,000 s: report the seconds your fast tests add and the slow file's wall
  time; near the limit run `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` first. Never raise a
  limit, never skip or loosen a test.
- No new screen or browser test, no deploy, no hosted database, no credential value in the repository.
- Stop every cluster: `pgrep -fa '[.]tmp/standby/'` prints nothing at the end; `.tmp/` is ignored already.

## Reuse notes

- No private-cluster helper exists in main: `tools/db/lib.mjs` and the `scratch.ts` helpers of
  `packages/server-admin/test` only reach the shared cluster as its superuser. Reuse `roles`,
  `hasCommand` and `root` of `tools/db/lib.mjs`; write one DECISIONS line saying so.
- Q31.2's CI question, decided: the cluster tests are slow tests, run by the acceptance suite, never by
  CI's `verify` job, so `.github/workflows/ci.yml` gets no install step (GitHub's ubuntu-24.04 image
  lists PostgreSQL 16 server binaries anyway; optionally confirm with
  `gh api repos/actions/runner-images/contents/images/ubuntu/Ubuntu2404-Readme.md --jq .content | base64 -d | grep -i postgres`:
  if reachable, quote it, otherwise say so; never a reason to block). One DECISIONS line.

## Existing code first (builder rule 14)

A cluster launcher is generic: one short search, installed packages first, then npm (for example
`embedded-postgres`, `pg-test-util`). Use one only if its licence is allowed and it runs the system's
PostgreSQL 16 binaries found as above (design 2.11: `PG_BINDIR`, no downloaded server); otherwise write
the small launcher. Say in the report what was searched and what was used.

## Tests

- `pg-local.test.ts` (fast): `findBinDir` with `PG_BINDIR` pointing at an empty folder and no other
  candidate fails with the message above (inject the candidates; start nothing).
- `pg-local.slow.test.ts`: two clusters at once on different ports; `wal_level` is `logical`; every
  role exists with the attributes above (read `pg_roles` and `pg_auth_members`); a wrong password is
  refused over TCP; both migrated with `migrate()` (the bookkeeping of `meta.schema_migrations` equal on
  both); each `url()` connects; `kill()` makes connections fail and `restart()` brings it back; `stop()`
  removes the folder (also after `kill()`); nothing listens on the shared cluster's port from this file;
  a folder with a dead owner pid and a running server is stopped and removed by the next
  `startCluster`; a killed cluster of a live owner survives another `startCluster` and restarts.

## Done when

- `pnpm verify` exits 0.
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/pg-local.slow.test.ts` passes twice in a row, and after
  each run `pgrep -fa '[.]tmp/standby/'` prints nothing and `.tmp/standby` holds nothing.
- `pnpm test tools/standby/test/pg-local.test.ts` passes.
- `pnpm test tools/test/vitest-projects.test.ts` passes (no slow file in the verify run).
- `docs/DECISIONS.md` has the reuse line and the CI line.
- The report gives the slow file's wall time and the seconds added to verify.

## Out of scope

The schema `standby` and the table list (TS7AS02); replication itself (TS7AS03).
