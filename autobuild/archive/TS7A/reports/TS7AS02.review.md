# TS7AS02 review

Reviewed the diff from e4f859d1 to 0d814e3e: migrations 3100 and 3101, `tools/standby/{tables,config,secrets}.mjs`, the three tests, the `parseDatabases` label argument and the DECISIONS lines.

## Problems found and fixed

1. **Correctness, medium: a malformed platform URL threw a bare `TypeError`.** `primariesOf` compared `placeOf(platformUrl)` before it validated the platform URL. With `MIGRATOR_PLATFORM_DATABASE_URL=not a url`, `loadStandbyConfig` threw `TypeError: Invalid URL` and not a `StandbyConfigError`, which breaks the brief's "Errors are `StandbyConfigError`". Fix: every primary URL, the platform's included, now goes through `direct()` before any comparison. `direct()` also refuses a URL that has no place, such as one with a `mysql://` scheme.
2. **Correctness, medium: a tenant database could drop out silently.** If a tenant database's id was `platform` (`TENANT_DATABASE_URL_PLATFORM`), the split layout overwrote it with the platform database, and that tenant database got no standby. This breaks the all-or-nothing rule. In the shared layout, `standbyEnv` would also have treated that tenant database as the platform database. Fix: a tenant id that gives the pair name `platform` is now refused.
3. **Reuse and correctness, MUST under the reuse rule: a duplicate of `placeOf`.** `config.mjs` had its own host-port-database `placeOf`, which repeats the private `placeOf` of `tools/backup/restore.mjs` but is weaker: it did not treat `localhost`, `127.0.0.1` and `::1` as one host. As a result, a platform URL on `localhost` and a `main` URL on `127.0.0.1` for the same database counted as split. The tool then demanded two pairs on one primary database, and the duplicate-primary check missed it as well. Fix: `placeOf` is now exported from `restore.mjs` (adding the `export` keyword is the only change there) and `config.mjs` uses it. The `databaseName` import is no longer used and is removed.

Tests added:
- `tools/standby/test/config.test.ts`: local hosts count as one; a malformed platform URL and one of another scheme are refused; a tenant id named `platform` is refused in both layouts.
- `tools/standby/test/no-leak.test.ts`: the three new refusals, each with the marker password in the URLs.

`docs/DECISIONS.md` has one new line at its end for this change.

## Checked, no change needed

- The migrations match design 3.1 except the `pg_temp` search path, which has its DECISIONS line. Both are idempotent and the two files are identical. There is no grant, and `beat()` is revoked from public.
- `tables.mjs`:
  - The skip list matches design 2.2.
  - It reuses `tableNames`, which excludes partitions.
  - In `checkPublishable`, identity `nothing` and unlogged tables are covered.
  - `tableDigests` builds its SQL only from identifiers that went through `quote_ident`, runs with `row_security = off` in one repeatable-read snapshot, and fixes the output settings.
- `secrets.mjs` reuses `cleaner` and `secretsOf` with no third copy. The `SWITCH_*` minimum-length deviation is recorded.
- The tests are honest. The KSB4 catalog checks run on scratch databases, not the shared ones, and the Q31.1 privileges are asserted for `erp_client`, `erp_admin` and `erp_dispatch`.
- No files were copied, so `THIRD_PARTY.md` needs no row. The step touches no UI.
- No frozen contract file changed.

## Commands run

- `pnpm verify`: exit 0, run in the background with output in `.tmp/verify.log`; `pnpm test ok in 878.1 s`.
- `pnpm test tools/standby/test tools/backup`: 13 files, 140 tests passed.
- `ERP_TEST_ENV=split pnpm test tools/standby/test/tables.test.ts`: 9 tests passed.
- `pnpm check:migrations`: 96 migration files ok.
- The definer-functions, definer-temp-types and tenant-tables tests: 16 tests passed.
- `pnpm test:contract` on the rls-catalog, client-role and sql-isolation tests: 32 tests passed.
- Not re-run, because the review changed no migration: `pnpm db:migrate` on each target and `pnpm kpi:k4 --gate`.
