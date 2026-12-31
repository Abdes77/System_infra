# TS7AS03 review: roles check, standby:init and standbySync

Independent review (tenant isolation: the guard, the fence, erp_replicator, the stored connection
string, secrets). Diff reviewed: e91d485e..9c6e0d49.

## Problems found and fixed

1. **MUST, fixed. A wrong replicator URL let `standby:init` wipe a live database.** The guard
   (`readGuard`) reads the role and the tenant rows through `pair.replicatorUrl`
   (STANDBY_REPLICATOR_URLS). The fence and the truncate (`fenceAndEmpty`) go through
   `pair.standbyUrl` (STANDBY_URLS). `loadStandbyConfig` never checks that the two name the same
   database. A replicator URL that pointed at an empty, migrated database therefore passed the guard.
   The truncate then hit whatever database the standby URL named, a live one included. The re-read
   inside `fenceAndEmpty` checks only `standby.state.role`, and a live database also has role `none`.
   I confirmed this by removing the fix: the new test's live `erp` database was fenced and truncated.
   Fix: `assertSameDatabase(pairName, standby, replicator)` in `tools/standby/sync.mjs`. Through the
   standby URL it takes a transaction advisory lock with a random key. The replicator must then see
   that lock in `pg_locks` for its own current database, with the same pid; `pg_locks` is readable by
   every role. Otherwise the init stops with `GUARD` ("do not reach the same database") before anything
   changes. `initPair` calls it before `readGuard`.
   Test: `setup.slow.test.ts` "refuses when the replicator URL reaches another, empty database than the
   standby URL (review)". The case builds an empty look-alike `erp_other` that has `standby.state`
   role `none` and empty `platform.tenants` and `tenant` schemas. The standby's `erp` holds a tenant
   row. The case expects a refusal and an unchanged snapshot on both sides.
2. **SHOULD, fixed. `standbySync` dropped parts on any database behind the standby URL.**
   `syncParts` drops every part of a published parent that the primary lacks. `standbySync` checked
   only the primary's publication and the subscription, and it checked the subscription through the
   replicator URL. A standby URL naming a live database, such as another pair's primary, would have
   lost its parts and their rows. Fix: `standbySync` now runs `assertSameDatabase` and refuses with
   `NOT_SET_UP` unless `standby.state` read through the standby URL is role `standby` of this pair.
   Test: `sync.slow.test.ts` "refuses a standby URL whose database is not this pair's standby, dropping
   nothing (review)". With role `none` the sync is refused and the parts stay unchanged. Once the role
   is back, the same sync creates and drops the expected parts.
3. One DECISIONS line records both fixes (`TS7AS03 (review)`), and the header comment of `setup.mjs`
   names the new step.

## Checked, no change needed

- **Guard:**
  - It reads as erp_replicator with `set local row_security = off`, so a role without BYPASSRLS gets an
    error, never a silent zero.
  - It covers `platform.tenants` and every ordinary or partitioned table of schema `tenant`; a parent's
    `exists` includes its parts.
  - It refuses role `primary`, a standby of another pair, an unknown role, a subscription without the
    standby role, and role `standby` without a subscription unless `--rebuild` is given.
  - `assertMigrations` runs first. `fenceAndEmpty` re-reads the role `for update` in the same
    transaction as the truncate. A primary whose role is `standby` is refused.
- **Fence:**
  - It revokes `CONNECT` from `public` and from every other holder, then grants it only to
    erp_migrator, erp_replicator and erp_backup.
  - It then checks with `has_database_privilege`, memberships included, that erp_client, erp_admin
    and erp_dispatch cannot connect, and rolls back otherwise. So on a host where erp_migrator does
    not own the database and its revoke is silently ignored, the fence fails closed.
  - Tested: 42501 at connect for all three application roles.
- **erp_replicator gets only design 2.3:** `EXECUTE` on `standby.beat()` on the primary and `CONNECT`
  on the standby (part of the fence). `standby:check` creates no role.
- **Stored connection string:** `subconninfo` is not readable by erp_client, erp_admin or erp_dispatch
  (pinned by the test). It is readable by erp_backup through `pg_read_all_data`. That is not an
  application role, and PostgreSQL 16 requires the password in the conninfo for a non-superuser owner.
  This is flagged in DECISIONS by the builder and left as a known residual risk: erp_backup's
  credential must be held like the replicator's, outside hosting projects.
- **Secrets:**
  - Every line of `runCheck`, `standbyInit` and `runInit`, and every error, goes through
    `standbyCleaner` or `cleanError`.
  - The subscription statement carries the source URL, but errors only surface a cleaned message.
  - `no-leak.test.ts` covers both commands with the marker password.
- **Reuse:** `checkOptions`, the cleaner of `secrets.mjs`, `tableDigests`, `standbyTables`,
  `checkPublishable`, `waitFor` and `loadStandbyConfig`/`requireSource` are reused. I found no
  duplicate implementation.
- **Waits and copying:** every wait uses `waitFor` with a deadline. Sequences are read as erp_migrator,
  which owns every sequence in a migrated database (checked on `erp_test`), and set as erp_replicator.
- **Frozen files and licences:** no frozen contract file (`packages/*/test/contract/**`,
  `docs/contracts/**`) was changed. `pg-local.mjs`, `tables.mjs`, `config.mjs` and `secrets.mjs` are
  unchanged. Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Not fixed (noted)

- `sourceUrl` (STANDBY_SOURCE_URLS) is not checked against `primaryUrl`. A wrong source makes the
  standby copy another database, but it cannot wipe a live one. The tool often cannot reach the
  source address itself.

## Commands run

- `ERP_SLOW_TESTS=1 pnpm test tools/standby/test/setup.slow.test.ts tools/standby/test/sync.slow.test.ts`
  passed: 2 files, 14 tests, about 11 s. Afterwards `pgrep -fa '[.]tmp/standby/'` printed nothing and
  `.tmp/standby` was empty.
- `pnpm test tools/standby/test` passed: 5 files, 70 tests. Durations from `.tmp/verify/vitest.json`:
  `no-leak.test.ts` 0.03 s, `roles.test.ts` 0.004 s.
- `pnpm typecheck` and `biome check tools/standby` are clean.
- `pnpm verify` ran once in the background (`.tmp/verify.log`) and exited 0 (`verify: ok in 1026.8 s`).
  That is near the limit, so I then ran `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`:
  deleted 30, failed 0.
