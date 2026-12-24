STATUS: DONE

# TS7BS10 · Two regions for tests and for a local run

New: `packages/db/test/regions/two-regions.ts` and `two-regions.test.ts` (8 cases), `tools/db/regions-target.mjs`, `tools/db/test/regions-target.slow.test.ts` (5 cases). Changed: `packages/db/src/env.ts` (target `regions`), `tools/db/lib.mjs` (three database names), `tools/db/local-env.test.ts` (4 new cases), `docs/DECISIONS.md` (6 lines).

Attempt 1 ended without a report, which is why its `grep` failed. Attempt 2 read that work, changed no code, and ran every command below again.

Verify: exit 0 in 1143 s

## Done when

1. `pnpm verify`: one full run to its end in the background, nothing beside it: "Test Files 1586 passed | 26 skipped", "Tests 60128 passed | 48 skipped", `verify: ok in 1142.4 s`, exit 0 (.tmp/ts7b-verify.log). The slow test file is not part of it (it needs `ERP_SLOW_TESTS=1`); see 3.
2. `pnpm test packages/db/test/regions/two-regions.test.ts`: exit 0, 8 passed. It covers:
   - a tenant of each region read and written through `getTenantDb` as `client` under its own region's environment, and both as `admin` under `eu`, each found in its own database only;
   - the `na` environment has no `main`;
   - no URL, password or key in an error;
   - `ca1` made on first use;
   - a second fixture beside the first, and the removal of an old database of a killed run.

   `client` under the other region's environment is not asserted (TS7BS12).
   Wall time of `twoRegions()`, three runs on an otherwise idle machine: 427, 379 and 378 ms. Also: one tenant 3 to 5 ms, the first `ca` tenant 186 to 196 ms, `drop()` 466 to 571 ms.
3. `ERP_SLOW_TESTS=1 pnpm test tools/db/test/regions-target.slow.test.ts`: exit 0, 5 passed: refusals, first run from empty databases, second run as the command, `db:migrate`, and the process of each region reaching its database. After both runs `readDatabaseIdentity` gives `main` and `na1`, each with nothing pending.
   `pnpm db:migrate --target regions`: exit 0, "migrate: ok, 0 file(s) applied" (platform and `main`).
4. `pnpm db:setup` twice: exit 0 both times, "db:setup ok: 5 roles, 11 databases". `pnpm test tools/db/local-env.test.ts`: exit 0, 13 passed.
5. docs/DECISIONS.md: who registers the target and why, and the public local key, are the first two of the six `- TS7BS10: ` lines at its end.

`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`: exit 0 each.

Flaky: none

## For the reviewer

- Use against a hosted database: no option or variable gives the target or the fixture a URL. `localUrl` builds each one from `localDbEnv`, so it names `localhost` with a local password. `ensureRegionsTarget` refuses another target, and `APP_ENV` or `VERCEL_ENV` `production`, before it connects. The key ring itself is public: a hosted environment that set `DATABASE_SECRET_KEYS` to it would seal its URLs with a known key, and no code refuses that. Its key id `local` makes such a row recognisable.
- Two files with the fixture: each has its own databases (time and random part in the name) and its own key, and changes no row of the shared test database. It drops only `erp_tworeg_*` databases older than 15 minutes, so a file that held its fixture for longer than that could lose it to another file. The scratch helper it follows has the same limit.

Deviations:
1. `tools/db/regions-target.mjs` also exports `localUrl`, `regionVars`, `registerRegionDatabase` and `openRegion`, which the fixture uses, so registration and variables exist once.
2. `ensureRegionsTarget` migrates the platform, `main` and `na1` in one `migrate()` and registers `na1` after it; the brief lists registration first. The registry table comes with the platform's migrations, and `setDatabase` opens only a migrated database.
3. It also takes `target` and `env` options, for the refusals, and refuses `VERCEL_ENV=production` besides `APP_ENV=production`.
4. The slow test drops and creates the three `erp_reg_*` databases, because a first run can be tested only from empty ones. A stack started with `--regions` must not run beside it. They are left ready.
5. `stub('eu')` leaves `APP_REGION` unset, as the deployment of today does.

Skipped: none. No live check belongs to this step. Rule 14: no search, as the brief says; no screen, so nothing for `autobuild/UI_DEFERRED.md`.

For docs: ARCHITECTURE: the local target `regions` has platform `erp_reg_platform`, `main` = `erp_reg_eu` (region `eu`) and `na1` = `erp_reg_na` (region `na`), the last reached only by sealed credentials; `localDbEnv('regions')` does not name `na1`. HOWTO: a test that needs two regions calls `twoRegions()` of `packages/db/test/regions/two-regions.ts` in `beforeAll` with `SCRATCH_TIMEOUT_MS`, stubs each entry of `stub('eu')` or `stub('na')` with `vi.stubEnv`, and calls `drop()` in `afterAll`. RUNBOOK (local): `pnpm db:setup` creates the three databases empty, `pnpm exec tsx tools/db/regions-target.mjs` migrates and registers them and may be run again; `pnpm db:migrate --target regions` takes the platform and `main` only; `ERP_SLOW_TESTS=1 pnpm test tools/db/test/regions-target.slow.test.ts` recreates them, so stop a `--regions` stack first.
For HUMAN_TODO: none
For THREAT_MODEL: `LOCAL_DATABASE_SECRET_KEYS` (tools/db/regions-target.mjs, key id `local`) is public and for a development machine only; it seals URLs with local passwords. A hosted environment must have its own `DATABASE_SECRET_KEYS`; a row of `platform.database_credentials` with key id `local` there is a fault.
