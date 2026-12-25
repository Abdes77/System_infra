# TS7AS03 · Roles, set-up and keeping the standby in step

## Outcome

An operator can check that both hosts have the roles logical replication needs (`pnpm standby:check`),
turn an empty database into a fenced, streaming standby of a primary (`pnpm standby:init`), and keep it
in step when parts, tables or sequences change (`standbySync`). A wrong address can never wipe a live
database. This step changes who can connect to a database (the fence) and uses a role that reads every
tenant (`erp_replicator`): it gets an independent review.

## Read

- `docs/design/part-31.md` sections 2.2, 2.3, 2.5, 2.9 (first two bullets), 3.1, 5.1
- `tools/standby/pg-local.mjs` (`startPair`, `query`), `tools/standby/test/support.ts`
- `tools/standby/tables.mjs`, `config.mjs`, `secrets.mjs` (TS7AS02)
- `tools/backup/run.mjs` (`assertCanReadAll`, `BackupRoleError`: the pattern of a role check by name)
- `tools/backup/args.mjs` (`checkOptions`), `package.json` (how `tsx` scripts are declared)

## Owns

- `tools/standby/roles.mjs`, `setup.mjs`, `sync.mjs` (new); `package.json`: scripts `standby:check`
  and `standby:init` (`tsx tools/standby/<file>.mjs`)
- `tools/standby/test/roles.test.ts` (fast), `setup.slow.test.ts`, `sync.slow.test.ts`; additions to
  `tools/standby/test/no-leak.test.ts`
- `docs/DECISIONS.md`: new lines at its end

## Do not change

- `tools/standby/pg-local.mjs`, `tables.mjs`, `config.mjs`, `secrets.mjs` except to fix a defect you
  report under Deviations; their tests stay as TS7AS01 and TS7AS02 left them.
- Migrations; `packages/**`; `vitest.config.ts`; `docs/contracts/**`.

## Interfaces

- `checkRoles(config)` (`roles.mjs`): for each pair, on the primary: `erp_replicator` with `LOGIN`,
  `REPLICATION`, `BYPASSRLS`, member of `pg_read_all_data`; `erp_migrator` member of
  `pg_signal_backend`. On the standby: `erp_replicator` with `LOGIN`, `BYPASSRLS`, member of
  `pg_create_subscription`, `pg_read_all_data`, `pg_write_all_data`, `pg_monitor`, and `CREATE` on the
  database. Returns every missing item as `<pair> <side> <role>: <attribute>`; `pnpm standby:check`
  prints them all and exits 1, or prints `standby:check ok` per pair. The tool creates no role.
- `standbyInit(config, { names, rebuild, log, timeoutMs })` (`setup.mjs`), in design 2.9's order:
  roles; the standby's applied migrations include all of the primary's (`meta.schema_migrations`);
  the guard; `standby.state` set (`standby` with the pair name on the standby, `primary` on the
  primary); `grant execute on function standby.beat() to erp_replicator` on the primary; the standby
  fenced (`revoke connect on database … from public`, `grant connect` to `erp_migrator`,
  `erp_replicator`, `erp_backup`); every published table truncated on the standby; publication
  `erp_standby` `with (publish_via_partition_root = true)` made or completed on the primary as
  `erp_migrator`; parts mirrored; subscription `erp_standby_<name>` made on the standby as
  `erp_replicator` with `copy_data = true, run_as_owner = true, disable_on_error = true,
  slot_name = 'erp_standby_<name>'` and connection `sourceUrl`; then it waits until every
  `pg_subscription_rel.srsubstate` is `r`, printing progress; then sequences (sync step 3).
  - Guard: role `none` and no row in `platform.tenants` nor in any table of schema `tenant`, counted as
    `erp_replicator` (BYPASSRLS; `erp_migrator` would see no tenant rows under forced row security), or
    `--rebuild` on a database whose role is `standby`. A refused database is left exactly as it was.
  - A second `init` on a streaming pair changes nothing and says so (no truncate, no new subscription,
    `standby.state.changed_at` unchanged). Role `standby` without a subscription and without `--rebuild`
    is refused with a message naming `--rebuild`.
  - `--rebuild`: drops the old subscription (and its slot on the primary when reachable), then the
    steps above again, so every row is copied anew.
- `standbySync(pair, { log })` (`sync.mjs`), design 2.5: parts (only partitions of published
  parents; bound from `pg_get_expr(relpartbound, oid)`; missing ones created on the standby, ones the
  primary dropped dropped there), tables (`alter publication erp_standby add table` for listed tables
  not in it, then `alter subscription … refresh publication with (copy_data = true)`), sequences
  (`setval` on the standby when the primary's `last_value` is larger; read with a role that may read
  them). Returns `{ partsCreated, partsDropped, tablesAdded, sequencesSet }`.
- PostgreSQL 16's rules for a subscription owned by a non-superuser (`pg_create_subscription`,
  `password_required`, `run_as_owner`, row security on the subscriber) are checked by these tests on the
  installed server; write what you found into DECISIONS.

## Track rules (every TS7A step)

- Work with targeted `pnpm test <paths>` and `pnpm typecheck`; run `pnpm verify` once at the end, in the
  background with its output in `.tmp/verify.log`, waiting with sleeps of at most about 9 minutes (verify
  takes about 800 s, longer than one shell call). Reviewers do the same.
- Every replication wait is a deadline-polled condition (`waitFor` of `pg-local.mjs`), never a fixed sleep.
- Fast tests reach a refused address as `127.0.0.1:1`; an unresolvable host (`*.invalid`) only in
  `no-leak.slow.test.ts` if it can stall; inject `connect_timeout` of at most 2 s and short heartbeat
  limits. `no-leak.test.ts` stays under 20 s in all; report its duration from `.tmp/verify/vitest.json`.
- `pg_ctlcluster 16 main start` before any database command.
- Reuse before port: reuse `checkOptions`, the cleaner of `secrets.mjs`, `tableDigests`/`tableCounts`;
  DECISIONS line `- TS7AS03: reuse existing <thing> instead of port (<why>)` for each. A duplicate of
  existing code is a MUST finding for the reviewer.
- Cluster tests are `*.slow.test.ts` (acceptance suite `standby`, never `pnpm verify`); give their
  hooks and cases explicit timeouts. Report each slow file's wall time and the seconds the fast tests
  add to verify (about 800 s of 1,000 s; near it run `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`).
  Never raise a limit, never skip or loosen a test.
- No credential value in the repository or in any output; every message goes through the cleaner.
- Stop every cluster: `pgrep -fa '[.]tmp/standby/'` prints nothing and `.tmp/standby` holds nothing.

## Tests

- `roles.test.ts` (fast): the message lists every missing attribute by pair, side and role (rows given).
- `setup.slow.test.ts`, on a pair seeded on the primary with a tenant, a member and records (including
  rows of the partitioned `tenant.records_v2`): `standby:check` names an attribute removed with
  `query()`; after `init`, `tableDigests` equal on both sides for every listed table; `erp_client` and
  `erp_admin` get `42501` when connecting to the standby; a standby holding a tenant row is refused and
  unchanged; a second `init` changes nothing; `--rebuild` copies again (a row written on the standby
  directly is gone, digests equal).
- `sync.slow.test.ts`: a range-partitioned parent made on both sides (as a migration would) and
  published by a sync; a part made on the primary appears on the standby after a sync, a dropped one
  disappears; a sequence advanced on the primary is at least as far on the standby after a sync.
- `no-leak.test.ts`: `standby:check` and `standby:init` against unreachable URLs carrying the marker
  password print no marker and no URL.

## For the reviewer (independent review: tenant isolation)

Check the guard cannot be passed by a live database, the fence leaves no application role able to
connect to the standby, `erp_replicator` gets nothing beyond design 2.3, the subscription's stored
connection string is not readable by application roles, and no output carries a secret.
Orchestrator note: the spec gave this review to Fable; it runs on Opus at high, and the orchestrator
writes the line for TS7AS03 into `autobuild/FABLE_OWED.md`.

## Done when

- `pnpm verify` exits 0.
- `pnpm test tools/standby/test` passes (fast tests, TS7AS01 and TS7AS02 tests unchanged).
- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/setup.slow.test.ts tools/standby/test/sync.slow.test.ts`
  passes, and nothing is left running or on disk under `.tmp/standby`.
- `pnpm standby:check` and `pnpm standby:init` exist in `package.json`.
- `docs/DECISIONS.md` has the reuse lines and the PostgreSQL 16 findings.

## Out of scope

`standby:migrate` (TS7AS04); status, watcher and `standby:resume` (TS7AS05); the switch (TS7AS06).
