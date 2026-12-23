STATUS: DONE

# TADOS03 · Platform tables

The seven tables of Q41.1901 are in `packages/db/migrations/platform/4180_ads_overview.sql`, declared in `packages/db/src/schema/platform.ts`, and the four that name a tenant are in `RESTORE_OUTSIDE` as `keep`.

## Done when

1. **`pnpm db:migrate` and `pnpm db:migrate --target test`, twice.** First run: `migrate: applied platform/4180_ads_overview.sql to erp_dev`, `migrate: ok, 1 file(s) applied`, and the same for `erp_test`. Second run, both: `migrate: ok, 0 file(s) applied`.
2. **`ads-overview-tables.test.ts` reads the catalog.** `node autobuild/steps/tado-checks.mjs tests packages/db/test/ads-overview-tables.test.ts`: `Test Files 1 passed (1)`, `Tests 27 passed (27)`.
   - Columns in order with type, nullability and default; the generated column; keys; foreign keys with `on delete cascade`; the ten indexes and no other; `schema/platform.ts` compared with the catalog.
   - Rights: `erp_admin` has the four verbs; `erp_client` gets 42501 on each of the seven for select, insert, update and delete.
   - `health_rank` 0, 1, 2, 3 for `bad`, `watch`, `ok`, null; it follows an update and cannot be written.
   - The seeded rows and their values.
   - At least one value outside each check is refused by that very check. The test compares its list with the check constraints of the catalog, so a check without a case fails.
3. **Sparse rows.** Same file: a row of `ads_stop_checks` with only its key and `tried_at` shows null in every other nullable column; a row of `ads_overview` with only `tenant_id`, `health` and `reasons` goes in.
4. **A lower number after 4180.** Same file, "goes in before a file with a lower number, which is applied alone when it arrives": the text of 4180 in a scratch schema, then `4100_late.sql` and `4122_late.sql`; only those two are applied, and the next run applies nothing.
5. **A deleted tenant.** `export-delete.test.ts`, "deletes the advertising rows of the tenant (TADOS03) and keeps those of B": the counts go from 1, 2, 2, 2 to 0 in the four tables, and B's rows are the same text as before.
6. **The wider tests and K1.** `node autobuild/steps/tado-checks.mjs tests packages/db packages/server-admin/test/restore packages/server-admin/test/export-delete`: exit 0, `Test Files 123 passed (123)`, `Tests 3144 passed (3144)`. `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (2517 cases, 0 failed; tenant tables covered 96 of 96; tenant procedures covered 225 of 225; tenant jobs covered 49 of 49)`.
7. **The gate's other commands.**
   - `node tools/verify.mjs --only typecheck`: `verify: ok in 68.6 s`
   - `--only lint`: `verify: ok in 4.8 s` (no finding in the files of this step)
   - `--only check`: `verify: ok in 77.9 s`
   - `tado-checks.mjs scope`: `scope: 7 files read`, exit 0
   - `tado-checks.mjs protected TADOS03`: exit 0
   - `tado-checks.mjs verified TADOS03` was not run: it needs the record of `save`, which the session makes (see Skipped).

Beyond the brief, the same test file pages through 3,000 rows by each of the three sorts, a third or more of them null in the money columns. Every row comes once, nulls stand at the end, and `explain` shows the sort's own index without a sort step, for the first page and for a page in the middle.

## Rule 14

Not a generic piece, so nothing was searched. Existing code used: `scratch()` of `packages/db/test/migrate/support.ts`, `createTestTenant` and `withConn` of `@erp/db/testing`, drizzle's `getTableConfig`, and the forms of `fleet/schema.test.ts` and `base-tables.test.ts`.

## Provides

- `packages/db/migrations/platform/4180_ads_overview.sql`: `platform.ads_overview`, `ads_overview_platforms`, `ads_change_index`, `ads_quota_slots`, `ads_platform_facts`, `ads_overview_state`, `ads_stop_checks`.
- `packages/db/src/schema/platform.ts`: `adsOverview`, `adsOverviewPlatforms`, `adsChangeIndex`, `adsQuotaSlots`, `adsPlatformFacts`, `adsOverviewState`, `adsStopChecks`.
- The expressions sorts and cursors must repeat: `coalesce(worst_usd_cents, -1) desc, tenant_id desc`; `coalesce(spent_usd_cents, -1) desc, tenant_id desc`; `health_rank, tenant_id`.

## For the chain session

Nothing for another track.

## Hand-over

`daily_limit` of `ads_platform_facts` and TADR's `dailyRequests` are one number (contract section 2). This step only seeds the column; nothing reads it yet.

## Deviations

- Five columns have a check that Q41.1901 does not name, so that no free text can enter them (Q41.1904): each element of `reasons` and `stop_causes` must be a code, `origin` is `managed` or `connected`, `currency` is three capitals, `version_for` is 1 to 40 characters of `A-Za-z0-9._-`. Recorded in `docs/DECISIONS.md`. A cause code of TADH or TADS that does not fit `^[a-z][a-z0-9_]{0,59}$` would be refused by `stop_causes`; TADOS01 should look at this when it compares names.
- The seeded values are checked on a copy of the migration in a scratch schema; in the shared test database only the presence of the rows is checked, because later steps may write to them. Recorded in `docs/DECISIONS.md`.

## Skipped

- The full `pnpm verify` (`save TADOS03`) was not run: the brief has a "Beside:" line, so the session runs it when both steps are built. This report therefore has no line of it. No live check was skipped and nothing goes to `docs/HUMAN_TODO.md`.

Verify: exit 0 in 1624 s (1602 test files, 62333 tests)
