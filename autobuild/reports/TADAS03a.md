STATUS: DONE

# TADAS03a: Tables

`tenant.ads_briefs` and `tenant.ads_planner_state` (tenant migration 4140) hold the planner's runs and what outlives them. `platform.ads_planner` (platform migration 4141) holds the switch for all tenants and the order of platforms; the client role reads it only through `platform_api.ads_planner_settings()`.

## Done when

1. **Both migrate commands run twice without a change.** The first `pnpm db:migrate` and `pnpm db:migrate --target test` applied the two files; every later run answers `migrate: ok, 0 file(s) applied`, exit 0. Before that both files were tried in a rolled-back transaction on `erp_test`.
2. **`packages/db/test/ads-briefs-tables.test.ts`** (34 tests, all passed):
   - one table-driven row per check constraint (27), each asserting the name of the constraint that refuses, and a case that compares this list with the catalog, so a check without a row fails;
   - valid values at their limits, the columns that must be given, the defaults of every column;
   - a second open run is refused (`ads_briefs_open_idx`), also by an update; an ended run beside it and another tenant's open run are not;
   - as tenant B and without a tenant, as `erp_client` and `erp_admin`: no row of A is read, updated, deleted or written, and no row of B can be handed to A.
3. **`packages/db/test/ads-planner-settings.test.ts`** (4 tests, all passed): `erp_client` reads through the function, is refused select, insert, update, delete and truncate, and holds no table or column right in the catalog; `erp_admin` changes the row and the function answers the change (rolled back in the run's database; through the typed method in a scratch database).
4. **`pnpm kpi:k1 --gate`**: exit 0, `K1: 0 leaks (2520 cases, 0 failed; tenant tables covered 98 of 98; ...)`. The isolation files of the gate (`client-functions.test.ts`, `platform-api.test.ts`) pass within `tests`: 5 files, 629 tests. The other tests of `packages/db` are in the full run; `covered TADAS03a packages/db/test`: ok.
5. **The gate.** Exit 0 each: `free`, `tests`, `pnpm db:migrate`, `covered`, `pnpm kpi:k1 --gate`, `scope`, `report`, `verified`, and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.

Verify: exit 0 in 1364 s (1553 test files, 59349 tests)

The full run was started four times; only the last one counts:

| Run | Result |
| --- | --- |
| 1 | killed by a restart of the container after about 16 minutes |
| 2 | red after 1724 s: the `beforeAll` of "runSuite" in `tools/kpi/test/kpi.test.ts` went over its 10 s limit; everything else passed |
| 3 | killed by a restart of the container after about 7 minutes |
| 4 | green, the line above |

The red test does not touch this track and passes alone (2 of 2 runs), but the file takes about 9 s even then, so it can fail again under load. It is recorded as `TADA-F1` in `autobuild/FINDINGS.md`; limit and test are unchanged. I found no cause of the restarts: memory and disk were free, and run 4 used under 2 GB when looked at.

Size: 276 + 606 (code: 138 lines of migrations, 138 of schema, types and manifest)

Rule 14: nothing generic is built (tenant tables, a definer function and their tests are platform-specific), so nothing was searched, no package added, no file copied. The settings test reuses the scratch databases of `packages/db/test/dated/scratch.ts`.

Provides:

- `tenant.ads_briefs`, `tenant.ads_planner_state`, `platform.ads_planner`; Drizzle `adsBriefs`, `adsPlannerState` (`packages/db/src/schema/tenant.ts`), `adsPlanner` (`packages/db/src/schema/platform.ts`).
- `platformApi().ads_planner_settings(): Promise<{ on: boolean; platformOrder: JsonObject | null }>`; no row: `{ on: false, platformOrder: null }`.
- For TADAS10a: an insert into `ads_briefs` must give `cause`, `stage`, `started_at`, `deadline_at` and `progress_at` (no defaults); the defaults are `status` `open`, `work` `{}`, `asks` 0, `attempt` 0. `cause_mark` may be null. The unique index of the open run is `ads_briefs_open_idx`. `values` is quoted in the migration's SQL.
- Row factories `ads_briefs` (an ended run) and `ads_planner_state` in `packages/db/test/tenant-rows.ts`.
- Both tables have the restore kind `keep`.

Deviations:

- None from the brief's columns and checks. Where it was silent: `cause` and `stage` are not null, and `platform.ads_planner` has no `updated_at` (two lines in `docs/DECISIONS.md`).
- `erp_client` has no right to use schema `platform`, so a refused statement alone does not prove that the table has no grant; the test therefore also reads the rights from the catalog.
- Changed outside "Owns": `docs/DECISIONS.md`, `autobuild/FINDINGS.md` (contract file, section 1) and `autobuild/kpi.json` (written by the K1 measurement).

Skipped: none. The step has no live check and no screen.
