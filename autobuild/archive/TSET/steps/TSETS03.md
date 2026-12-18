# TSETS03 · Tables: tenant `3790_module_settings`, platform `3791_module_setting_presets`

## Outcome

The settings registry has its storage, so TSETS04 to TSETS06 write against a fixed schema
(design part 37 section 3, `autobuild/SPEC.md` Q37.121). Additive migrations that apply on an
empty and on a filled database:

- tenant `packages/db/migrations/tenant/3790_module_settings.sql`: `tenant.module_settings
  (tenant_id uuid not null, module text not null, key text not null, value jsonb, cleared_at
  timestamptz, version int not null default 1, updated_by uuid, updated_at timestamptz not null
  default now(), primary key (tenant_id, module, key))`. A reset keeps the row as a tombstone
  (`value` null, `cleared_at` set, version bumped) so versions keep counting and an old
  `expectedVersion` can never write after a reset. Checks: `(value is null) = (cleared_at is not
  null)`, `module ~ '^[a-z][a-z0-9_]{0,39}$'`, `key` matches `KEY_PATTERN` of
  `@erp/settings-registry` (dotted lower-case segments, at most 64 characters), `version >= 1`,
  and a size backstop `octet_length(value::text) <= 32768` (looser than the application's
  16,384 bytes of canonical JSON, because `jsonb::text` adds spaces); no foreign key;
  `select tenant_fn.protect('tenant.module_settings');`. Model the file on
  `packages/db/migrations/tenant/3600_inbox_settings.sql`.
- platform `packages/db/migrations/platform/3791_module_setting_presets.sql`:
  - `platform.module_setting_presets (preset text not null, module text not null, key text not
    null, value jsonb not null, updated_at timestamptz not null default now(), updated_by uuid,
    primary key (preset, module, key))`; checks: the preset name is either `plan:` followed by a
    plan key or a named preset `[a-z][a-z0-9_-]{0,39}`; the plan part must accept every key
    `platform.plans.key` holds today (no constraint exists there: take printable ASCII without
    spaces, 1 to 64 characters, and test it against the seeded keys of
    `tools/seed/platform.mjs` and every plan of the test database); the same module and key
    checks, the same size backstop, `value` not null. `erp_client` gets no privilege
    on it (staff write it through `authDb('admin')`, which has the table verbs by the default
    privileges of 0001, as for `platform.inbox_routes`).
  - `alter table platform.tenant_overrides add column setting_preset text` with a check that it
    is a named preset `[a-z][a-z0-9_-]{0,39}` (null allowed; a plan's preset is never assigned): the staff's per-tenant choice of a named preset, the "override row" of
    the spec's default decision. Additive; no existing function changes.
  - `platform_api.module_setting_presets_of(p_preset pg_catalog.text) returns table (module
    pg_catalog.text, key pg_catalog.text, value pg_catalog.jsonb)`: every row of that preset,
    ordered by module and key; nothing else.
  - `platform_api.module_setting_preset_name(p_tenant_id pg_catalog.uuid) returns
    pg_catalog.text`: only `tenant_overrides.setting_preset` of that tenant, null when none (or no
    overrides row, or an unknown tenant). The server builds `plan:<plan key>` itself from the
    tenant runtime it already holds (TSETS04).
  - Both functions follow `docs/HOWTO.md` "How to add a definer function" exactly (security
    definer, `set search_path = pg_catalog, platform, pg_temp`, every type schema-qualified, no
    backslash, `revoke all ... from public`, granted by name to `erp_client, erp_admin`), as
    `packages/db/migrations/platform/3600_inbox_routes.sql` does.

Around them, as TINB did for its tables:
- Drizzle: `tenant.module_settings` in `packages/db/src/schema/tenant.ts`;
  `platform.module_setting_presets` and the new column in `packages/db/src/schema/platform.ts`.
- `packages/db/src/contract.ts` and `packages/db/src/platform-api.ts` (callers use `platformApi()`):
  `module_setting_presets_of(preset: string): Promise<{ module: string; key: string; value: Json }[]>`
  and `module_setting_preset_name(tenantId: string): Promise<string | null>`, beside `inbox_route_*`.
- `TENANT_TABLES` in `packages/db/src/tenant-tables.ts`: `module_settings: { restore: 'restore' }`
  (tenant configuration; `docs/HOWTO.md` "Add a tenant table"). No `RESTORE_OUTSIDE` change:
  `platform.tenant_overrides` already has its entry and the presets table names no tenant.
- Row factory in `packages/db/test/tenant-rows.ts`; `SELECT, INSERT, UPDATE, DELETE on
  tenant.module_settings` and the two `EXECUTE on platform_api.module_setting_*` lines in
  `packages/db/test/client-role.extras.json`.
- Isolation: each function's arguments in `functions` of
  `packages/server/test/isolation-inputs/platform-api.ts` (B's tenant id gives B's preset name,
  never A's); the two names in `SURFACE` of `packages/server/test/isolation/client-functions.test.ts`
  under `CF-8`, with a comment line like the inbox's, after the inbox's entries; the `CF-8` row of
  `docs/THREAT_MODEL.md` admits them in one separate sentence added at the end of the row's last
  cell (presets are platform data of no tenant, read by name; a tenant's assigned preset name
  reveals no more than `tenant_runtime`'s plan, CF-2). Insert every entry of a shared list
  (schemas, `TENANT_TABLES`, row factories, `client-role.extras.json`) in its sorted position. `pnpm kpi:k1` must count
  `tenant.module_settings` (the generic table cases of `packages/server/test/isolation/tables.test.ts`
  pick it up through the row factory; add a case only if the reading says it is uncovered).

## Read

- `docs/design/part-37.md` section 3; `autobuild/SPEC.md` Q37.121
- `docs/HOWTO.md` "Add a migration", "Add a tenant table", "How to add a definer function"
- `packages/db/migrations/tenant/3600_inbox_settings.sql`, `packages/db/migrations/platform/3600_inbox_routes.sql`
- `packages/db/src/platform-api.ts` and `packages/db/src/contract.ts` around `inbox_route_`
- `packages/server/test/isolation-inputs/platform-api.ts` around `inbox_route_claim` (line ~669)
- `packages/server/test/isolation/client-functions.test.ts` lines 100–140; `docs/THREAT_MODEL.md` row `CF-8`
- `packages/db/test/inbox-tables.test.ts` (the test shape to copy)

## Owns

- The two migration files (new)
- `packages/db/src/schema/tenant.ts`, `packages/db/src/schema/platform.ts`, `packages/db/src/contract.ts`,
  `packages/db/src/platform-api.ts`, `packages/db/src/tenant-tables.ts` (additions)
- `packages/db/test/tenant-rows.ts`, `packages/db/test/client-role.extras.json` (additions)
- `packages/db/test/module-settings-tables.test.ts` (new)
- `packages/server/test/isolation-inputs/platform-api.ts`, `packages/server/test/isolation/client-functions.test.ts` (entries)
- `docs/THREAT_MODEL.md` (CF-8 row, added words)

## Do not change

- Every frozen file. `packages/db/test/contract/platform-api.test.ts` filters by its own
  `FUNCTIONS` list and needs no entry; `client-role.allow.json` is frozen (the new grants go in
  `client-role.extras.json`).
- Applied migrations; `e2e/**`.

## Interfaces

- Provides the tables and `platformApi().module_setting_presets_of`,
  `platformApi().module_setting_preset_name` to TSETS04 (resolver) and TSETS06 (staff presets).

## Done when

- `pnpm verify` exits 0
- `pnpm db:migrate && pnpm db:migrate` and `pnpm db:migrate --target test && pnpm db:migrate --target test` succeed; `pnpm check:migrations` passes
- `pnpm test packages/db/test/module-settings-tables.test.ts` passes: each check refuses a bad
  module, key and preset name; the primary keys refuse duplicates;
  `erp_client` cannot select, insert, update or delete `platform.module_setting_presets`;
  the tombstone check refuses a null value without `cleared_at` and the reverse; a value of
  20,000 bytes is accepted and one over 32,768 refused (the backstop); every seeded plan key
  passes the preset check as `plan:<key>`; `module_setting_presets_of` returns only the named
  preset's rows; `module_setting_preset_name` gives null without an assignment, the assigned
  name once `tenant_overrides.setting_preset` is set, and null for an unknown tenant
- `pnpm test packages/db/test/tenant-tables.test.ts packages/db/test/security packages/server/test/isolation/client-functions.test.ts` passes, and `pnpm test:contract packages/db/test/contract/client-role.test.ts packages/db/test/contract/platform-api.test.ts`
- `pnpm kpi:k1 --gate` and `K4_STEP=TSETS03 pnpm kpi:k4 --gate` are run by the gate after you
  finish: do not run them yourself (they take long); make sure the row factory and the client
  role lines are in place so K1 counts `tenant.module_settings`

## Out of scope

- Any code that reads or writes these tables (TSETS04–TSETS06).

## For the reviewer (independent: you did not see the work)

This changes tenant isolation (a tenant table, a platform table, definer functions the client
role may call, a column on `platform.tenant_overrides`). Check: the primary key starts with
`tenant_id` and the table is protected; no foreign key; the client role cannot write or read
the presets table except through `module_setting_presets_of`; both functions follow both
definer rules and are granted by name; `module_setting_preset_name` reveals nothing beyond the
assigned preset name; the tombstone and size checks hold; the CF-8 wording holds. Leave K1 and
K4 to the gate (do not run them). Do not read `autobuild/reports/TSETS03.md`
before you have formed your own findings. Then append one row to the table of
`autobuild/FABLE_OWED.md`, in its format:
`| TSET | TSETS03 | independent review of tenant.module_settings, platform.module_setting_presets and platform_api.module_setting_* (tenant isolation) done on Opus at high; Fable second look owed | autobuild/archive/TSET/FABLE_OWED.md |`.
