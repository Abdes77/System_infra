STATUS: DONE

# TDSNS07: Design selection storage

## Done when

- `pnpm verify` exits 0: ran in full (run in the background). Its log ends with
  `Test Files  723 passed | 14 skipped (737)`, `Tests  26046 passed | 23 skipped (26069)`,
  `verify: ok`, exit 0.
- First check: `pg_ctlcluster 16 main start; pnpm db:setup && pnpm db:migrate && test -f …0060… &&
  pnpm test packages/db/test/security packages/db/test/tenant packages/db/test/contract/client-role.test.ts
  packages/db/test/contract/platform-api.test.ts packages/server/test/design` gives
  `Test Files  13 passed (13)`, `Tests  1136 passed (1136)`, exit 0. The frozen `client-role` and
  `platform-api` contract tests are unchanged; the new privileges are in `client-role.extras.json`.
  Migration order: `erp_dev` was migrated fresh (0060 before 0090/0095/01xx) and `erp_test` had
  everything else already (0060 applied after it). The ACLs of `platform.design_settings`,
  `platform_api.design_default()` (with its `proconfig`) and `tenant.design_settings` are the same in
  both databases: platform table `erp_admin=arwd` only, function `X` for erp_admin and erp_client,
  tenant table `erp_client=arw`, `erp_admin=r`.
- `resolve.test.ts` (`packages/server/test/design/resolve.test.ts`, 9 tests, all passing). Every
  case that writes or checks the platform row runs inside `withPlatformDesignPack`. The tests prove:
  no rows gives `default`; a platform row `compact-dark-topbar` gives that pack for every tenant; a
  tenant row without the feature is ignored; with the feature (granted by override) the tenant's
  pack wins over the platform row; an unknown key in either row gives the fallback, and so does a
  tenant reset (`null`); tenant A's row never changes tenant B's answer; the helper restores the
  row it found (an existing row, or none) when `fn` returns and when `fn` throws; and a second
  caller waits for the lock until the first call has restored the row.
- `node tools/checks/migrations.mjs` printed `migrations ok: 78 migration files` and exited 0.

## What was built

- Feature key `design.packs` (off; left out of the test plans in `packages/server/src/testing.ts`
  and `packages/server/test/billing/support.ts`).
- `packages/db/migrations/platform/0060_design_settings.sql`: a table that holds one row at most,
  with the pattern check. `platform_api.design_default()` is a security definer function with
  `search_path = pg_catalog, platform, pg_temp` and qualified types; execute is revoked from public
  and granted to erp_client and erp_admin. Every table grant and revoke is stated in the file.
- `packages/db/migrations/tenant/0060_design_settings.sql`, shaped like `1300_device_settings.sql`.
- Drizzle tables, the `design_default()` wrapper and its line in the contract, the extras privilege
  lines, the base-tables test (staff can only read the table), the row factory and the isolation
  input.
- `packages/server/src/design.ts`: `platformDesignPack`, `tenantDesignPack`,
  `designOf(tenant, runtime?)` and `DESIGN_PACKS_FEATURE`, all exported from `@erp/server`.
- `withPlatformDesignPack` and `PLATFORM_DESIGN_LOCK_KEY` in `packages/server/src/testing.ts`.

## Deviations

- `design_default` takes no argument, so it has no id of tenant B to swap. The unchanged K1 test
  `packages/server/test/isolation/platform-api.test.ts` refuses any entry that swaps no id. I
  changed it so that only entries with `args: []` are exempt, and each such entry gets its own case:
  called as erp_client, it must succeed (which proves the function really takes no argument),
  answer nothing of B and change nothing of B. This file was not frozen for this step. Entries with
  arguments are checked exactly as before.
- `packages/server/test/isolation/client-functions.test.ts` (CF-1 pins the client's function
  surface) now has `design_default` under CF-8. Its CF-8 case calls the function, and its CF-9 case
  checks that `select * from platform.design_settings` is refused with 42501.
  `docs/THREAT_MODEL.md` row CF-8 names the function.
- `packages/api-contract/test/contract.test.ts`: added `design.packs` to the ordered list of feature
  keys, as each earlier key was added.
- `packages/server/test/billing/support.ts`: its `standard` plan helper gives every key not on its
  list. Without `design.packs` on that list, the plan got the new key and `tools/seed/platform.test.ts`
  failed (it checks the eight features of `standard`). I added the key there, like `builder.theme`,
  and deleted the stray `standard`/`design.packs` row the first run left in the local test database.
- `withPlatformDesignPack` can be nested: a call inside another call's `fn` (detected with
  AsyncLocalStorage) reuses the connection that holds the lock. Otherwise the helper's own restore
  tests would wait forever for a lock their caller holds.
- `designOf` takes an optional `RuntimeReader`. The default is one shared `runtimeReader()` with the
  request path's 30 s cache; tests pass a fresh reader so a feature granted a moment ago is seen.
- erp_admin keeps `select, insert, update, delete` on `platform.design_settings`, restated by name,
  so that TDSNS08's staff procedure can write it.
- All of these are recorded in `docs/DECISIONS.md` (`- TDSNS07:` lines).

## Skipped

- None. No live check is involved.

## Rule 14 / 15 / 16

- Rule 14: no search. This is storage specific to the platform, as the brief says.
- Rule 15: not applicable.
- Rule 16: no screen was built and none was deferred for this step; procedures and routes are
  TDSNS08 and TDSNS09.
