STATUS: DONE

# TS7BS02 · Regions in code, and a deployment without a main tenant database

Verify: exit 0 in 1858 s

(`pnpm verify`, second full run, output in `.tmp/ts7b-verify.log`: 1529 files passed, 26 skipped; 59283 tests passed, 48 skipped. Its typecheck was
answered from the turbo cache of the first run, on the same tree. The first run ended with exit 1, see `Flaky:`.)

## Done when

- `pnpm verify` exits 0: `verify: ok in 1857.8 s`, `EXIT 0 in 1858 s`.
- `pnpm test packages/db/test/regions/agree.test.ts`: exit 0, 2 passed. Each side changed alone, by hand, and put back: `iad1` to `iad2` in `REGIONS`: 1 failed;
  a row `ap` added to `platform.regions` of the local test database: 2 failed; after both were undone: 2 passed.
- `pnpm test packages/db/test/regions/env.test.ts`: exit 0, 12 passed. The rules of `appRegion`, `appRegionProblem`, `regionCursor`, `servingRegion`,
  `servedDatabaseRegions`; the variables per role; every error of today word for word with `APP_REGION` unset, empty, blank and `eu`; the client's role check and
  ping with `APP_REGION=na` and no tenant database.
- `pnpm test packages/db/test/env-urls.test.ts`: exit 0, 3 passed (nine environments added to its list, no case changed).
  `pnpm test packages/db/test/migrate/env.test.ts`: exit 0, 10 passed (file untouched).
- `pnpm test packages/server/test/regions/setting.test.ts`: exit 0, 24 passed. `ca`, `xx` and two more unfit values: 503 `app-region-invalid` on the routes tried
  of the client and the portal API, health included; unset, empty, `eu`, `na`: healthy; `na` is healthy without any tenant database, `eu` is not. The staff side is
  proven through `staffSettingsRefusal()`, the only refusal `packages/server-admin/src/app.ts` asks; that package has no change.
- docs/DECISIONS.md: five lines `- TS7BS02: `, the first two for the 503 and for `admin` and `migrator` keeping the requirement.

Also `pnpm test packages/db/test/write-path/exports.test.ts`: exit 0, 7 passed.

Flaky: `tools/kpi/test/kpi.test.ts` > `runSuite`, in the first full verify: `Hook timed out in 10000ms` in its `beforeAll`, which starts a whole nested Vitest with
its global setup. Nothing of this step is on that path. Alone: 22 passed. The full verify was run again and passed.
Also seen once, in a run of several files by hand: Vitest printed "close timed out after 10000ms ... 4 Vite servers". The single runs above did not print it; the cause was not looked into.

Deviations:
- `commandEnv` (env.ts) changed too, which the brief does not name: with `APP_REGION=na` and only `DISPATCH_TENANT_DATABASE_URL_NA1` set (a worker) it fell back to the
  local `dev` databases, so `dispatchDatabaseIds` answered a local `main`. A regional environment that names `CLIENT_PLATFORM_DATABASE_URL`,
  `ADMIN_PLATFORM_DATABASE_URL` or a dispatch URL `_<ID>` is now kept. Its scan of names runs only in a regional process with no platform URL at all.
- `openQueue` without an id in a regional deployment without `main` says `DISPATCH_TENANT_DATABASE_URL is not set` (it would have said `..._MAIN`).
- The comment at the head of `packages/server/src/routes/health.ts` names the new reason.
- In `.env.example` the line has one more sentence than the brief: what an unfit value does.
- What this step does not close: `APP_REGION=eu` or unset on the North American project is fit, and no code compares a tenant's region yet (TS7BS03, TS7BS12). The
  refusal is on the two APIs only; the job worker does not read `APP_REGION` yet.

Skipped: none

Reuse (rule 14): platform-specific, nothing searched. The refusal reuses `settingsRefusal` and `settingsRefusalStage`.

UI deferred: none

For docs: ARCHITECTURE section 18: `APP_REGION` (client, portal; default `eu`; read by `appRegion()` of `packages/db/src/regions.ts`), `loadDbEnv`/`platformUrlOf`/`tenantUrlOf` without `TENANT_DATABASE_URL` for `client` and `dispatch` when `isRegionalDeployment()`, `admin` and `migrator` as before, `dispatchConfigured` true with any `DISPATCH_TENANT_DATABASE_URL_<ID>` there, `commandEnv` without the `dev` fallback there; section 5: health reason `app-region-invalid` (`APP_REGION_INVALID`, last entry of `settingsRefusal()`). HOWTO "Add a region": the migration's row and `REGIONS` change together (`packages/db/test/regions/agree.test.ts`). RUNBOOK: `app-region-invalid` means `APP_REGION` is set to something other than `eu` or `na`; correct the variable on that hosting project and deploy again.
For HUMAN_TODO: none
For THREAT_MODEL: a wrong `APP_REGION`: a value that is no self-serving region is refused by both APIs (503, the value is never logged or answered); a fit but wrong value (`eu` or empty on the North American project) is not detected by this step and rests on the host guard (TS7BS03) and the pool guard (TS7BS12); a `TENANT_DATABASE_URL` set on a regional project by mistake is still accepted as `main` until the pool guard.
