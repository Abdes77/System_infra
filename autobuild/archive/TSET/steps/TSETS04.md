# TSETS04 · Store, resolver and the module registry of the server

## Outcome

Server code can read a module's resolved settings for a tenant and write or reset a tenant value safely
(`autobuild/SPEC.md` Q37.122, design part 37 M1, M6). In `packages/server/src/settings-module/`:

- `registry.ts`: the server's one `SettingsRegistry` of `@erp/settings-registry`. `registerModuleSettings(mod:
  ModuleSettings): void` (throws on a module registered twice), `moduleSettingsRegistry(): SettingsRegistry`.
  `modules.ts` holds `export const MODULE_SETTINGS: readonly ModuleSettings[] = []` (no module declares settings
  yet; a module adds its `defineModule(...)` here), registered when `registry.ts` loads. Tests add fixture
  modules through `registerModuleSettings` and remove them with a helper exported only from
  `packages/server/src/testing.ts` (the existing test-only entry). `registry.ts` and `modules.ts` import nothing
  but `@erp/settings-registry` and the modules' declaration files (no `@erp/db`, no environment): TSETS07's
  `pnpm settings:docs` loads them alone.
- `store.ts`, through `getTenantDb`'s `TenantDb` and `commitChange` only (CLAUDE.md "Data"):
  - `readTenantValues(db: TenantDb, module: string): Promise<StoredValue[]>` (key, value, version, `updatedAt`
    ISO, `cleared: true` for a tombstone) of the tenant's `tenant.module_settings` rows of that module.
  - `setTenantValue(db, actor, { module, key, value, expectedVersion: number | null }): Promise<{ version:
    number; changed: boolean }>`: unknown module or key → `SettingNotFoundError`; not `tenantEditable` →
    `SettingNotEditableError`; invalid value → `ValidationError` of `@erp/db` with one issue per problem (path
    `value.<path>`, the problem's code); `expectedVersion` null means "no row yet", a number the row's version
    (a tombstone's too). Concurrency is decided by the database, not by a read before the write: an existing row
    is changed with `update ... where tenant_id = $1 and module = $2 and key = $3 and version = $expected` and a
    row count of 0 is `SettingConflictError` (reason `version`, like `ChannelConflictError` of
    `packages/server/src/inbox/channels/store.ts`); a first value is an `insert` whose primary-key violation
    (another first insert won the race) is also `SettingConflictError`, never a 500. So two sets with the same
    `expectedVersion`: exactly one succeeds, the others get the conflict. The tidied value is stored; a value
    equal (`sameValue`) to the live stored one changes nothing and writes no audit row (`changed: false`).
    Otherwise one `commitChange`: the write with `version + 1`, `cleared_at` null, `updated_by` the actor, audit
    action `settings.module.set` with target `<module>.<key>`, outbox event `settings.module.changed` with
    payload `{ module, key, version }` (never the value; a `sensitive` setting's audit summary says only that it
    changed).
  - `resetTenantValue(db, actor, { module, key, expectedVersion: number }): Promise<{ removed: boolean }>`: the
    same refusals and the same version rule; it keeps the row as a tombstone (`value` null, `cleared_at` now,
    `version + 1`), never deletes it, so versions keep counting and an old `expectedVersion` cannot write after
    a reset (an invalid stored row can be reset too); a reset of an absent or already cleared value changes
    nothing (`removed: false`); audit `settings.module.reset`, event `settings.module.changed`.
- `resolver.ts`:
  - `presetNameOf(tenantId: string, planKey: string): Promise<string>`: the assigned name from
    `platformApi().module_setting_preset_name(tenantId)` (TSETS03; null when none), else `plan:<planKey>`. The
    plan key comes from the tenant runtime the caller holds (`ctx.runtime.planKey` in a request;
    `platformApi().tenant_runtime(tenantId)` in a job).
  - `createModuleSettingsReader({ db, planKey }): ModuleSettingsReader` with `resolve(module: string):
    Promise<ResolvedModule>`, `view(module)` (the `moduleView` of the package: what `settings.module.get`
    answers) and `value<T>(module, key): Promise<T>`. It reads the tenant's preset name once, the preset's rows
    once (`module_setting_presets_of`, filtered by module) and each module's tenant rows once, and keeps those
    rows for its own lifetime: one reader per request or job run, never shared between tenants. `resolve` calls
    `resolveModule` over the cached rows on every call (the rows are cached, the result is not memoised), so KT1
    measures real resolving. An unknown module → `SettingNotFoundError`.
  - `moduleSettingsFor(ctx: { db: TenantDb; runtime: { planKey: string } }): ModuleSettingsReader`: one reader
    per request context (a `WeakMap` keyed by the context object), the "cached per request" of the spec.
  - Every issue of a resolve (an invalid or out-of-scope stored value that fell back to the layer below) is
    reported once per reader with `console.warn('settings.module.invalid_value', { tenantId, module, key, layer,
    reason, codes })` and never with the value.
- `errors.ts`: `SettingNotFoundError`, `SettingNotEditableError`, `SettingConflictError` (the source's
  `server/errors.ts` is not ported; these map to the contract's `NOT_FOUND`, `FORBIDDEN`, `CONFLICT` in
  TSETS05).
- `index.ts` of the folder exports the above; `packages/server/src/index.ts` re-exports
  `registerModuleSettings`, `moduleSettingsRegistry`, `moduleSettingsFor`, `createModuleSettingsReader` and the
  error classes (TSETS06 and modules use them).
- `packages/server/package.json` depends on `@erp/settings-registry` (`workspace:*`).

Port, do not rewrite (builder rule 15): the read and write logic of the source's
`packages/settings/src/server/store.ts` (`write`, `applySettingChanges`), `resolver.ts` (`loadSettings`,
`createSettingsResolver`) and `rows.ts` (`loadLayers`), adapted from its agency, segment and business scopes to
the layers preset and tenant, from Drizzle and its history table to `TenantDb`, `commitChange` and the platform
functions; and the cases of `server/settings.db.test.ts` that still apply (defaults without rows; precedence
preset then tenant; every kind of JSON value stored and read unchanged; text that looks like JSON stays text;
rows written behind the store's back are ignored and reported; versions, audit; no write when the value is in
force; reset and versions keep counting; stale `expectedVersion` conflicts; a sensitive setting's audit says
"changed" only). The source's case "two saves at once both succeed one after the other" is replaced by its
opposite here: two saves naming the same `expectedVersion` (and two racing first saves with null) give exactly
one success and conflicts for the rest; say so in `THIRD_PARTY.md`'s change cell. Each copied file gets its
`THIRD_PARTY.md` row (source URL and branch, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`, licence `owner's
own code`, the changes). Clone the source as `autobuild/steps/TSETS01.md` says if you need it.

KT1 (spec): with a fixture module of 200 settings and tenant values for some of them, resolving all 200 for one
tenant takes at most 5 ms after the first read (the reader's cached rows; the median of 20 `resolve` calls after
one warm-up, with `performance.now()`). The case asserts the 5 ms bound only with `KT1=1` (a check of this step
and of the acceptance step, run alone); without it, inside `pnpm verify` beside the whole suite, it asserts a
loose 50 ms bound so it never flakes. It prints `KT1 median <n> ms` either way.

## Read

- `autobuild/SPEC.md` Q37.122, Q37.125; `docs/design/part-37.md` M6
- `packages/settings-registry/src/index.ts` (TSETS01 and TSETS02's exports)
- `packages/server/src/inbox/binding.ts` around `commitChange` (lines 240–300) and
  `packages/server/src/inbox/channels/store.ts` lines 80–90 and 520–700 (`ChannelConflictError`, the version
  check and the `commitChange` update and remove)
- `packages/db/src/write-path.ts` lines 1–60 and 120–140 (`Change`, `commitChange`)
- `packages/db/migrations/tenant/3790_module_settings.sql` and the `platform-api.ts` additions of TSETS03
- `packages/server/test/inbox/binding.test.ts` (a store test against the test database, to copy its set-up)
- The source's `packages/settings/src/server/{store,resolver,rows}.ts` and `settings.db.test.ts`

## Owns

- `packages/server/src/settings-module/**` (new), `packages/server/src/index.ts` and
  `packages/server/src/testing.ts` (exports), `packages/server/package.json`, `pnpm-lock.yaml`
- `packages/server/test/settings-module/**` (new)
- `THIRD_PARTY.md` (rows), `docs/DECISIONS.md` (lines at the end, for choices you make)

## Do not change

- `packages/settings-registry/**` (TSETS01, TSETS02; report a defect there instead of changing it), migrations,
  every frozen file, `e2e/**`.

## Interfaces

- Consumes the package of TSETS01 and TSETS02 and TSETS03's table and `platformApi().module_setting_*`.
- Provides to TSETS05 (procedures), TSETS06 (staff validation through `moduleSettingsRegistry`), TSETS07 (docs
  from `moduleSettingsRegistry`) exactly the names above.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/settings-module` passes: the ported store cases above, layer precedence with a
  preset by plan and an assigned preset (`tenant_overrides.setting_preset`), reset keeps a tombstone and an old
  `expectedVersion` conflicts after it, two concurrent sets with one `expectedVersion` give one success and one
  `CONFLICT`, two racing first sets the same, a reader of tenant A never returns B's values (two tenants, same
  module and key), the reader reads each source once (count the queries or spy on the functions), the warn line
  holds no value, and the KT1 timing case (loose bound)
- `KT1=1 pnpm test packages/server/test/settings-module/resolver.test.ts` passes (5 ms bound)
- `pnpm check:db-access` and `pnpm check:imports` pass

## Out of scope

- The procedures (TSETS05), staff presets (TSETS06), docs (TSETS07), moving existing settings onto the registry.

## For the reviewer (independent: you did not see the work)

This is the tenant data path of the registry. Check: every read and write goes through the `TenantDb` of the
request (no raw connection, no tenant id taken from input); writes only through `commitChange`; the reader's
cache cannot outlive its request or be shared across tenants; no value reaches a log line, an audit summary of a
sensitive setting or the event payload; an invalid stored value never reaches a caller; the version rule holds
under concurrency and after a reset. Leave K1 to the gate (do not run it). Do not read
`autobuild/reports/TSETS04.md` before your own findings. Then append this row to `autobuild/FABLE_OWED.md`:
`| TSET | TSETS04 | independent review of the settings store and per-request resolver (tenant data path) done on Opus at high; Fable second look owed | autobuild/archive/TSET/FABLE_OWED.md |`
