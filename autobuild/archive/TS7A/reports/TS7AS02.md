STATUS: DONE

# TS7AS02 · Schema `standby`, the table list (KSB4) and the configuration with secret cleaning

## Done when

- `pnpm verify` exits 0: run once at the end in the background (`.tmp/verify.log`):
  `verify: pnpm test ok in 842.3 s` / `verify: ok in 842.4 s` / exit 0. (A first run failed at
  `pnpm lint` on formatting of the new test files and two optional chains in `tables.test.ts`;
  fixed, `pnpm lint` exit 0, then the full run above.) Durations of the new files from
  `.tmp/verify/vitest.json`: `config.test.ts` 0.01 s (12 tests), `no-leak.test.ts` 0.02 s
  (18 tests; well under 20 s), `tables.test.ts` 0.20 s (9 tests, plus about 1 s of hook for the
  template copy). Together they add about 2 s to verify.
- `pnpm test tools/standby/test`: `Test Files 4 passed (4)`, `Tests 44 passed (44)`, exit 0.
  `ERP_TEST_ENV=split pnpm test tools/standby/test/tables.test.ts`: `Tests 9 passed (9)` (the run
  covers three scratch databases: the template copy and one per kind of migration). No
  `erp_ts7a_tables_*` database remains afterwards (count 0).
- `pnpm db:migrate --target <t>` twice on `dev`, `test`, `split`: each exit 0
  (first runs applied the 2 new files on dev/test, then `migrate: ok, 0 file(s) applied` each time).
- `pnpm check:migrations`: `migrations ok: 96 migration files`, exit 0.
  `pnpm test packages/db/test/security/definer-functions.test.ts packages/server/test/isolation/definer-temp-types.test.ts`:
  `Test Files 2 passed (2)`, `Tests 9 passed (9)`, exit 0.
- `pnpm test:contract packages/db/test/contract/rls-catalog.test.ts packages/db/test/contract/client-role.test.ts packages/db/test/contract/sql-isolation.test.ts`:
  `Tests 32 passed (32)`, exit 0. `pnpm test packages/db/test/tenant-tables.test.ts tools/backup`:
  `Test Files 10 passed (10)`, `Tests 98 passed (98)`, exit 0. None of these files was changed.
- `pnpm kpi:k4 --gate`: `K4: 0 failed of 5110 requests ... target met`, exit 0 (it updated
  `autobuild/kpi.json` and `docs/KPI_LOG.md` as the measurement does).
- `docs/DECISIONS.md`: new lines at its end: the `pg_temp` search path of `beat()`, the
  tenant-table manifest line, the reuse lines for the secret cleaning, `parseDatabases`,
  `tableCounts` (and `tableNames`), `assertDirectUrl` (with `databaseName`) and `loadDbEnv`, and
  one line on the extra refusals of the configuration.

## What was built

- `packages/db/migrations/platform/3100_standby.sql`, `packages/db/migrations/tenant/3101_standby.sql`:
  design 3.1's statements, identical, idempotent; `beat()` with `pg_catalog, standby, pg_temp`.
- `tools/standby/tables.mjs`: `STANDBY_SKIP` (five entries with reasons), `skipEntryOf`,
  `standbyTables(sql, skip?)` (over `tableNames` of `tools/backup/restore.mjs`), `checkPublishable`
  (no key with default identity, identity `nothing`, unlogged), `tableDigests` (count and 16 bucket
  sums, one repeatable-read read-only transaction, `row_security = off`, fixed TimeZone, DateStyle,
  IntervalStyle, extra_float_digits, bytea_output so both sides print values alike).
- `tools/standby/config.mjs`: `loadStandbyConfig`, `requireSource`, `standbyEnv`, the two defaults.
- `tools/standby/secrets.mjs`: `StandbyError`, `StandbyConfigError`, `standbySecrets`,
  `standbyCleaner`, `cleanError`, over the backup's `cleaner` and `secretsOf`.
- `tools/backup/run.mjs`: only the optional `label` argument of `parseDatabases` (default
  `BACKUP_DATABASES`).
- Tests: `tools/standby/test/tables.test.ts`, `config.test.ts`, `no-leak.test.ts` (all fast; the
  marker password is made at run time; the refused address is `127.0.0.1:1`, `connect_timeout=2`).

## Deviations

- `StandbyError` and `StandbyConfigError` live in `secrets.mjs` (config re-exports the latter) so
  `cleanError` can keep the class without a circular import.
- `parseDatabases`' message "has no postgres:// URL" is reworded to "has no PostgreSQL URL" by the
  configuration, since the no-leak test forbids any `postgres://` text in a message (the backup's own
  message and tests are unchanged).
- `loadStandbyConfig` also refuses a standby that names its own primary, two standbys on one
  database and two primary variables on one database (other than platform with `main`);
  `standbyEnv` of a configuration without pairs throws. `SWITCH_*` values that are not URLs count as
  secrets from 8 characters on (a flag like `1` would otherwise blank every `1`). DECISIONS line.
- `tableDigests` counts rows in the same scan as its sums instead of calling `tableCounts` (which
  opens its own transaction); `tableCounts` is reused in the test to check the counts. DECISIONS line.
- Under `pnpm test:split` the catalog assertions on the per-kind databases cover every table of the
  database, not only the schemas the migration files create: a superset of the brief's check, and
  it passes.
- A pooler URL's refusal names the variable and pair, not the host (the message of
  `assertDirectUrl` is replaced, since it carries the host name).

Rule 14: no generic standard is implemented here (platform-specific configuration and catalog
queries), so no package search was made; existing code reused: `cleaner`, `secretsOf`,
`parseDatabases`, `tableNames`, `tableCounts`, `assertDirectUrl`, `databaseName`, `loadDbEnv`,
`createFromScratchTemplate`, `psql` of `tools/db/lib.mjs`.

UI: none built or deferred (no screen belongs to this step).

Skipped: none (no live check in this step).
