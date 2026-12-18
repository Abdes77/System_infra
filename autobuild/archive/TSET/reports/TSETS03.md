STATUS: DONE

Step TSETS03: tenant table `tenant.module_settings` (tenant migration 3790), platform table
`platform.module_setting_presets`, column `platform.tenant_overrides.setting_preset`, and the
definer functions `platform_api.module_setting_presets_of` and `platform_api.module_setting_preset_name`
(platform migration 3791).

## Done when

- `pnpm verify` exits 0: ran it in full. Output ends with `Test Files 895 passed | 17 skipped (912)`,
  `Tests 32604 passed | 30 skipped`, `verify: pnpm test ok in 816.1 s`, `verify: ok in 816.2 s`, exit 0.
  An earlier run failed at `pnpm lint` because one new line in `packages/db/src/platform-api.ts`
  was not formatted. I formatted it and verify then passed.
- `pnpm db:migrate && pnpm db:migrate` and `pnpm db:migrate --target test && pnpm db:migrate --target test`:
  the first run applied 3790 and 3791 to the existing, filled local database. Every run after that
  printed `migrate: ok, 0 file(s) applied`. `pnpm check:migrations` printed `migrations ok: 95 migration files`.
- `pnpm test packages/db/test/module-settings-tables.test.ts`: 18 passed. The cases:
  - Bad module, key and version are refused with 23514, on every tenant database.
  - Bad preset names are refused, both named and `plan:` forms.
  - A bad `tenant_overrides.setting_preset` is refused, including `plan:standard`.
  - The primary keys refuse duplicates with 23505 in both tables. Another tenant may use the same module and key.
  - erp_client gets 42501 on `platform.module_setting_presets` for select, insert, update and delete.
  - Tombstone: a null value without `cleared_at` is refused, and so is a value with `cleared_at`.
    A tombstone row is accepted. A reset then a write counts versions 1, 2, 3.
  - Size: values of 20,000 and 32,768 bytes are accepted and 32,769 bytes is refused, in both tables.
  - Every plan key passes as `plan:<key>`: the seeded `standard` (read from `tools/seed/platform.mjs`),
    `testing`, and every row of `platform.plans` in the test database.
  - `module_setting_presets_of` returns only the named preset's rows, ordered by module and key.
    A `plan:` preset of the same name is not included, and an unknown name or `%` returns nothing.
  - `module_setting_preset_name` gives null with no overrides row and null with a row but no preset.
    Once set it gives the assigned name, only for that tenant, and null for an unknown tenant.
  - Both functions are security definer, owned by erp_migrator, have `search_path=pg_catalog, platform, pg_temp`,
    are granted to erp_client and erp_admin, and are not granted to PUBLIC.
  - The primary key is `tenant_id,module,key`, there are 0 foreign keys, and RLS is enabled and forced.
  - A row of tenant A is not visible to B, and B cannot write a row with A's tenant id (42501).
- `pnpm test packages/db/test/tenant-tables.test.ts packages/db/test/security packages/server/test/isolation/client-functions.test.ts`:
  passes. Together with the new file above: `Test Files 8 passed (8)`, `Tests 128 passed (128)`.
  `packages/server/test/isolation/platform-api.test.ts` and `packages/db/test/contract/sql-isolation.test.ts` also pass.
- `pnpm test:contract packages/db/test/contract/client-role.test.ts packages/db/test/contract/platform-api.test.ts`:
  `Test Files 2 passed (2)`, `Tests 1018 passed (1018)`.
- `pnpm kpi:k1 --gate` and `K4_STEP=TSETS03 pnpm kpi:k4 --gate`: not run, as the brief says; the gate runs them.
  K1 will count `tenant.module_settings`: it has a row factory in `packages/db/test/tenant-rows.ts`,
  the line `SELECT, INSERT, UPDATE, DELETE on tenant.module_settings` and both `EXECUTE on platform_api.module_setting_*`
  lines in `client-role.extras.json`, both functions in `functions` of `isolation-inputs/platform-api.ts`,
  and both in `SURFACE` under CF-8.

## What was built

- `packages/db/migrations/tenant/3790_module_settings.sql`:
  - The table as the brief gives it, with the tombstone, module, key, version and 32,768-byte size checks.
  - The key check is `char_length(key) <= 64` plus `^[a-z][a-z0-9_]*([.][a-z][a-z0-9_]*)*$`, which is the
    same as `KEY_PATTERN` and has no backslash.
  - No foreign key, and `tenant_fn.protect`.
- `packages/db/migrations/platform/3791_module_setting_presets.sql`:
  - The table, with preset check `^plan:[!-~]{1,64}$` or `^[a-z][a-z0-9_-]{0,39}$`, the same module, key and
    size checks, and `value` not null. erp_client gets no grant on it.
  - `tenant_overrides.setting_preset` with a check that allows only a named preset.
  - The two functions: language sql, stable, security definer, `set search_path = pg_catalog, platform, pg_temp`,
    all types schema-qualified. `revoke all ... from public`, then granted by name to `erp_client, erp_admin`.
- Drizzle descriptions: `moduleSettings` in `packages/db/src/schema/tenant.ts`, and `moduleSettingPresets`
  plus `tenantOverrides.settingPreset` with its check in `packages/db/src/schema/platform.ts`.
- `PlatformApi.module_setting_presets_of` / `module_setting_preset_name` and the `ModuleSettingPresetRow` type
  in `packages/db/src/contract.ts`, implemented in `packages/db/src/platform-api.ts` next to `inbox_route_*`.
- `TENANT_TABLES.module_settings: { restore: 'restore' }`, the row factory, the client-role extras lines,
  the isolation inputs, the `SURFACE` entries (CF-8, with a comment after the inbox entries), and the CF-8 wording.

## Deviations

- THREAT_MODEL CF-8: the brief says to add the admitting sentence "at the end of the row's last cell".
  That cell is the Proof list of test files. So I put the sentence at the end of the Control cell, the one
  that begins "admitted:". I also added `packages/db/test/module-settings-tables.test.ts` to the Proof list.
  Recorded in `docs/DECISIONS.md`.
- `packages/db/test/tenant-tables.test.ts` is outside Owns, but it counts the `restore` entries. The count
  went from 40 to 41, and the test title and comment were updated to match, as T08E did for its tables.
  Nothing was loosened.
- The test reads the seeded plan key from `tools/seed/platform.mjs` as text rather than importing it.
  That file imports `packages/api-contract-admin`, a staff package, and `packages/db` imports no tool.
- The world of the isolation suite plants no preset, so the swapped `module_setting_presets_of` and
  `module_setting_preset_name` calls answer nothing of B or null. `module_setting_preset_name` is marked
  `trusted: ['tenantId']`: the server passes the tenant id, and B's id gives B's name.
- Shared lists (`TENANT_TABLES`, `client-role.extras.json`, row factories, schemas) are not alphabetical.
  Each new entry went directly after the inbox entries, which is where the most recent track's entries sit.

## Reuse (rules 14 and 15)

Nothing was searched. These are platform-specific tables and functions (tenant isolation, record storage),
which rule 14 excludes, and there was nothing to port from Customer-Support for them. The patterns and the
key rule come from main: `3600_inbox_settings.sql`, `3600_inbox_routes.sql`, and `KEY_PATTERN` of `@erp/settings-registry`.

## UI deferred

None. The step builds no screen.

## Skipped

None. No live check is needed: no account or key.
