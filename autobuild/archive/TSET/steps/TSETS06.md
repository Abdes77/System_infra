# TSETS06 · Staff presets: `staff.settingPresets.list`, `.set`, `.remove`, `.assign`

## Outcome

Staff set a module's preset values per plan (`plan:<plan key>`) or as a named preset, and may
give one tenant a named preset instead of its plan's (the spec's default decision: "staff may
also assign a named preset per tenant (an override row)"). A tenant only ever reads the result
(`autobuild/SPEC.md` Q37.121, Q37.123, Q37.125; design part 37 M9). Staff-only code stays in the
four staff packages (CLAUDE.md).

- Contract, in `packages/api-contract-admin/src/contract.ts`: a member `settingPresets` of the
  existing `staff` router object (beside `me`), so the paths are `staff.settingPresets.*`:
  - `list` (`adminProcedure('tenants.read')`): input `{ preset: string, cursor?: string, limit?:
    number (1–200, default 100) }` → `{ rows: [{ preset, module, key, value, updatedAt, updatedBy
    }], nextCursor: string | null, presets: string[] (every name in use, at most 500) }`: the rows
    of one preset, ordered by module and key, one page at a time.
  - `set` (`'plans.write'`): `{ preset, module, key, value }` → `{ preset, module, key }`.
  - `remove` (`'plans.write'`): `{ preset, module, key }` → `{ removed: boolean }`.
  - `assign` (`'plans.write'`): `{ tenantId, preset: string | null }` → `{ tenantId, preset }`:
    writes `platform.tenant_overrides.setting_preset` (upsert of the tenant's overrides row; null
    clears it, so the tenant falls back to `plan:<plan key>`).
  Reuse the existing permissions `tenants.read` and `plans.write` (no new staff permission, no
  migration of `staff.roles`). Add `staff.settingPresets.list` to `READ_ONLY_PROCEDURES` of
  `packages/server-admin/src/audit.ts`; the writes are audited in their own transaction with
  `context.audit.record(tx)` as `packages/server-admin/src/procedures/overrides.ts` does.
- Handlers `packages/server-admin/src/procedures/setting-presets.ts`, wired in
  `packages/server-admin/src/procedures/index.ts` (`staff: { me: staffMe, settingPresets: ... }`),
  writing through `authDb('admin')` as `overrides.ts` does. `set` validates before it writes:
  the preset name matches the check of migration 3791, the module and key are declared in
  `moduleSettingsRegistry()` of `@erp/server` (else `VALIDATION` `unknown_setting`), `'preset'`
  is in the setting's `scopes` (else `VALIDATION` `scope_not_allowed`), and the value passes
  `validateSetting` of `@erp/settings-registry` (else `VALIDATION` with one issue per problem,
  path `value.<path>`); a `plan:<key>` preset whose plan does not exist in `platform.plans` is
  refused (`VALIDATION` `unknown_plan`, path `preset`); the tidied value is stored with
  `updated_by` the staff id. `assign`
  refuses an unknown tenant (`NOT_FOUND`) and a bad name or a `plan:` name (`VALIDATION`).
- The staff audit row keeps a summary of each input (`summarizeInput` of
  `packages/server-admin/src/audit.ts`), which would hold the preset value. Add a per-procedure
  redaction there, for example `REDACTED_INPUT: { 'staff.settingPresets.set': ['value'] }`, so the
  row records that a value was set (`"value": "[redacted]"`), never the value itself, with a test
  in `packages/server-admin/test/settings-presets/`. `packages/server-admin/package.json` depends on
  `@erp/settings-registry` (TSETS01 allowed the import).
- A change reaches tenants on their next request: TSETS04's reader reads presets per request (no
  process cache to reset).
- Port source: the source's `packages/settings/src/server/presets.ts` copied preset values into
  per-business overrides (`applySegmentPreset`); here the preset is a layer read at resolve time,
  so nothing of it is copied. Write the line
  `TSETS06: reuse existing overrides pattern of packages/server-admin/src/procedures/overrides.ts instead of port of the source's server/presets.ts (presets are a layer read at resolve time, not copied values)`
  at the end of `docs/DECISIONS.md`.

## Read

- `autobuild/SPEC.md` Q37.121, Q37.123; `docs/design/part-37.md` M9
- `packages/api-contract-admin/src/contract.ts` lines 60–72 and 395–430; `packages/api-contract-admin/src/roles.ts`
- `packages/server-admin/src/procedures/overrides.ts` (whole), `packages/server-admin/src/procedures/index.ts`, `packages/server-admin/src/audit.ts` lines 1–60
- `packages/server-admin/test/overrides/overrides.test.ts` and `support.ts` (the test set-up to copy)
- `packages/db/migrations/platform/3791_module_setting_presets.sql` (TSETS03)
- `packages/server/src/settings-module/index.ts` (TSETS04's exports)

## Owns

- `packages/api-contract-admin/src/contract.ts` (the `settingPresets` member and its schemas)
- `packages/server-admin/src/procedures/setting-presets.ts` (new), `packages/server-admin/src/procedures/index.ts`, `packages/server-admin/src/audit.ts` (the read-only name and the input redaction), `packages/server-admin/package.json`, `pnpm-lock.yaml`
- `packages/server-admin/test/settings-presets/**` (new)
- `docs/DECISIONS.md` (lines at the end)

## Do not change

- `packages/settings-registry/**`, `packages/server/src/settings-module/**` (report a defect
  instead), migrations, `STAFF_PERMISSIONS` and `STAFF_ROLES`, every frozen file, `e2e/**`; no
  screen (rule 16).

## Interfaces

- Consumes `moduleSettingsRegistry`, `registerModuleSettings` (tests) of `@erp/server`;
  `validateSetting` of `@erp/settings-registry`; the table and column of TSETS03.
- Provides `staff.settingPresets.*` to TSETS08 and to the staff screen deferred in TSETS07.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server-admin/test/settings-presets` passes: set, list (paging, preset
  required), remove, assign and clear; each refusal above, `unknown_plan` among them; one audit
  row per write whose input summary holds no value; a value set for
  `plan:<key>` is what TSETS04's reader resolves for a tenant on that plan, an assigned preset
  wins over the plan's, and clearing the assignment returns to the plan's
- `pnpm test packages/server-admin/test/staff-roles packages/server-admin/test/coverage.test.ts packages/server/test/settings-module` passes (the staff matrix covers the four new procedures by itself: `support` may `list`, not write)

## Out of scope

- A preset per segment or per unit; any screen; tenant procedures (TSETS05).

## For the reviewer (independent: you did not see the work)

This changes permissions (staff procedures that change what tenants resolve). Check: each
procedure names the right staff permission; nothing of it is reachable from the tenant API or
imported outside the four staff packages; values are validated against the declaration before
they are stored; `assign` touches only the named tenant's row; audit rows exist and hold no
value. Do not read `autobuild/reports/TSETS06.md` before you have formed your own
findings. Then append one row to the table of `autobuild/FABLE_OWED.md`, in its format:
`| TSET | TSETS06 | independent review of staff.settingPresets.* (staff permissions, preset writes) done on Opus at high; Fable second look owed | autobuild/archive/TSET/FABLE_OWED.md |`.
