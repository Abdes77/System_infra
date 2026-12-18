# TSETS03 review (independent, Opus at high)

No changes needed.

The only edit is the row the brief asks for in `autobuild/FABLE_OWED.md` (TSET, TSETS03, independent review done on Opus at high, Fable second look owed).

## What was checked

- **Tenant table** (`packages/db/migrations/tenant/3790_module_settings.sql`): the primary key is `(tenant_id, module, key)`. There is no foreign key and `tenant_fn.protect` is called. The test confirms the primary key order, zero foreign keys and forced RLS from the catalog. The checks match the brief:
  - tombstone `(value is null) = (cleared_at is not null)`;
  - module `^[a-z][a-z0-9_]{0,39}$`;
  - the key check is the same as `KEY_PATTERN` of `@erp/settings-registry` (`char_length <= 64` plus the dotted-segment regex; `$` in PostgreSQL ARE also matches only at the end of the string);
  - `version >= 1`;
  - `octet_length(value::text) <= 32768`. A null tombstone value passes this check, as it should.
- **Platform table** (`packages/db/migrations/platform/3791_module_setting_presets.sql`):
  - Preset check is `plan:[!-~]{1,64}` or `[a-z][a-z0-9_-]{0,39}`. A named preset cannot contain `:`, so the two forms cannot be confused.
  - `value` is not null, and the module, key and size checks are the same as in the tenant table.
  - `erp_client` gets 42501 for select, insert, update and delete (tested).
  - `tenant_overrides.setting_preset` accepts only a named preset or null. `plan:*` is refused (tested).
  - No existing function or restore or export entry needed a change. `tenant_overrides` keeps its `keep` entry in `restore/outside.ts`, and the presets table names no tenant.
- **Definer functions**:
  - Both are `security definer` with `search_path = pg_catalog, platform, pg_temp`.
  - Every type is schema-qualified, the SQL bodies contain no casts or backslashes, and `revoke all ... from public` is followed by a grant by name to `erp_client, erp_admin`. `packages/db/test/security` passes.
  - `module_setting_presets_of` returns only rows whose name matches exactly (`'%'` returns nothing).
  - `module_setting_preset_name` returns only `setting_preset` of that tenant, or null. That reveals nothing beyond the name, and the name says no more than the plan that `tenant_runtime` already returns (CF-2).
- **Isolation**:
  - Both functions have entries in the isolation inputs. Only `preset_name` trusts `tenantId`. For `presets_of`, B's id inside the preset name returns no rows.
  - `SURFACE` lists both under CF-8. The THREAT_MODEL CF-8 sentence holds. It is placed in the Control cell, and the reason is recorded in DECISIONS: the last cell is the Proof list.
  - `TENANT_TABLES`, the row factory (its key is valid and unique for each call) and the `client-role.extras.json` lines are in place, so K1 counts `tenant.module_settings`.
- **Drizzle and API**: the Drizzle descriptions match the SQL. `contract.ts` and `platform-api.ts` match the signatures in the brief.
- **Tests**: `module-settings-tables.test.ts` covers every "Done when" item with real assertions on the real database (nothing is mocked). No test was weakened. `tenant-tables.test.ts` changed its count from 40 to 41 `restore` tables, which is correct.
- **Frozen files and third-party code**: no frozen contract file changed (`packages/*/test/contract/**`, `docs/contracts/**`). Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Minor note (not changed)

- The CF-8 "impact" cell does not name what the two new functions reveal: a preset's rows, read by name, and a tenant's assigned preset name. The brief asked for exactly one sentence, so it was left as is.

## Commands run

All passed:

- `pnpm db:migrate` twice and `pnpm db:migrate --target test` twice: 0 files applied on the repeat.
- `pnpm check:migrations`: 95 files.
- `pnpm test packages/db/test/module-settings-tables.test.ts packages/db/test/tenant-tables.test.ts packages/db/test/security packages/server/test/isolation/client-functions.test.ts`: 128 passed.
- `pnpm test:contract packages/db/test/contract/client-role.test.ts packages/db/test/contract/platform-api.test.ts`: 1018 passed.
- `pnpm verify`: exit 0 in 12 min 35 s.

K1 and K4 were left to the gate.
