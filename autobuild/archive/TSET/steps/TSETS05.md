# TSETS05 · Tenant procedures `settings.module.get`, `.set`, `.reset` and feature `settings.module`

## Outcome

A workspace administrator can read a module's settings with the layer each value comes from,
change a tenant-editable setting and reset it, through one API (`autobuild/SPEC.md` Q37.123,
Q37.125; design part 37 section 4). Nothing changes for anyone until a tenant has the new
feature key, which starts off.

- Feature key `settings.module` in `FEATURES` of `packages/config/src/features.ts` (description:
  "Module settings: read and change the typed settings modules declare, per workspace; off
  unless granted"); `docs/HOWTO.md` "Add a feature key" is the whole recipe.
- Contract `packages/api-contract/src/contract/settings.ts`, exported as `settings` from
  `packages/api-contract/src/contract/index.ts`: `settings.module.get`, `.set`, `.reset`, each
  `procedure({ feature: 'settings.module', scope: 'tenant', grant: 'customize', effect })`, `get`
  `effect: 'read'`, the other two `'change'`. `@erp/api-contract` does not import
  `@erp/settings-registry` (not allowed by the dependency rules): describe the field description
  and values as JSON (`jsonObjectSchema` and `z.unknown()` of the existing schemas).
  - `get({ module })` → `{ module, hash, settings: [{ key, labelKey, helpKey, field (the
    description, JSON), default, scopes, tenantEditable, value, source ('default' | 'preset' |
    'tenant'), inherited: { value, source }, tenant: { value, version, valid } | null,
    tenantVersion }],
    issues: [{ layer, key, reason, codes }] }`: the `view` of TSETS04's reader for this request
    (`moduleSettingsFor(ctx)`), settings in declaration order, issues without values.
  - `set({ module, key, value, expectedVersion })` (`expectedVersion: number | null`) →
    `{ version, changed }`; `reset({ module, key, expectedVersion })` → `{ removed }`. Errors:
    unknown module or key `NOT_FOUND`; not `tenantEditable` a plain `FORBIDDEN` without data
    (`FORBIDDEN` of `packages/api-contract/src/errors.ts` has no data schema); invalid value
    `VALIDATION` with one issue per problem (path `value.<path>`); stale version or a lost race
    `CONFLICT`. `get` gives each setting's `tenantVersion` (the version the next set or reset must
    name, a tombstone's too). Input sizes are bounded in the contract
    (module and key by their patterns, the value by the 16,384-byte limit, checked again by the
    store).
- Handlers `packages/server/src/procedures/settings.ts`, wired into the router of
  `packages/server/src/procedures/index.ts`, built like `packages/server/src/procedures/inbox.ts`
  (`impl.settings.module.get.handler`, `tenantContext(context)`, map the store's errors to the
  contract's). They call only TSETS04's `moduleSettingsFor`, `setTenantValue`,
  `resetTenantValue` with `t.db` and `t.actor`: the tenant always comes from the request, never
  from input.
- `docs/ARCHITECTURE.md` section "## 10. API contracts": one added row for the group, in the
  table's format (`packages/api-contract/test/contract.test.ts` compares the table with the
  contract): `` | `settings.module` (feature `settings.module`, grant `customize`) | `get`, `set`, `reset` (track TSET: ...) | ``,
  inserted in its sorted position among the groups.
- Isolation and stage tests (`docs/HOWTO.md` "Set `effect` on a new procedure"):
  `packages/server/test/isolation-inputs/settings.ts` gives each procedure a valid call; it
  registers its own fixture module `isolation_probe` (one tenant-editable setting and one
  that is not) through `registerModuleSettings`, and the call of tenant A must leave B's row and
  answer unchanged (the generic procedure cases of `packages/server/test/isolation/procedures.test.ts`
  read the inputs by glob). `packages/server/test/billing-stage/matrix.test.ts` then covers the
  read-only stage by itself (`set` and `reset` refused, `get` answers).
- Tests `packages/server/test/procedures/settings-module.test.ts` against the test app (copy the
  set-up of `packages/server/test/procedures/inbox-admin.test.ts`): feature off → `NOT_FOUND`;
  a member without `customize` → `FORBIDDEN` on all three; `get` shows default, preset and
  tenant sources and an invalid stored row as an issue; `set` then `get` shows the tenant value
  and version; a non-editable setting refused; an invalid value refused with paths; stale
  version `CONFLICT`; `reset` returns to the inherited value; the audit row and the event exist
  and hold no value of a sensitive setting.

The procedure's port source is the request-facing part of the source's
`packages/settings/src/server/service.ts` (`viewForUser`, `updateForUser`): take its checks and
cases, not its agency and client-portal rules; add its `THIRD_PARTY.md` row if you copy code.

## Read

- `autobuild/SPEC.md` Q37.123, Q37.125
- `docs/HOWTO.md` "Add a feature key", "Set `effect` on a new procedure"
- `packages/api-contract/src/meta.ts`, `packages/api-contract/src/contract/inbox.ts` lines 1–40 and 117–150
- `packages/server/src/procedures/inbox.ts` lines 1–80 and 170–200; `packages/server/src/procedures/index.ts`
- `packages/server/src/settings-module/index.ts` (TSETS04's exports)
- `packages/server/test/isolation-inputs/inbox.ts` lines 1–60 and `types.ts`; `packages/server/test/procedures/inbox-admin.test.ts` (set-up)

## Owns

- `packages/config/src/features.ts` (one entry, appended after the last key as the list's convention is)
- `docs/ARCHITECTURE.md` section 10 (one added row)
- `packages/api-contract/src/contract/settings.ts` (new), `packages/api-contract/src/contract/index.ts`
- `packages/server/src/procedures/settings.ts` (new), `packages/server/src/procedures/index.ts`
- `packages/server/test/isolation-inputs/settings.ts`, `packages/server/test/procedures/settings-module.test.ts` (new)
- Small additions to `packages/server/src/settings-module/**` only where a handler needs an export
  that is missing (say so in the report)

## Do not change

- `packages/settings-registry/**`, migrations, every frozen file, `e2e/**`; no screen (rule 16).

## Interfaces

- Consumes TSETS04: `moduleSettingsFor`, `setTenantValue`, `resetTenantValue`,
  `registerModuleSettings`, the three error classes.
- Provides `settings.module.*` to TSETS08 (attack cases) and to the screens deferred in TSETS07.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/procedures/settings-module.test.ts packages/api-contract/test/contract.test.ts` passes
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts` passes
- `pnpm kpi:k1 --gate` is run by the gate after you finish (do not run it yourself): the
  isolation inputs must cover the three `settings.module.*` procedures

## Out of scope

- Staff presets (TSETS06); the attack cases of TSETS08; any screen.

## For the reviewer (independent: you did not see the work)

This changes permissions (a new tenant API behind grant `customize` and a feature key). Check:
each procedure names `settings.module`, `scope: 'tenant'`, `grant: 'customize'` and the right
`effect`; the tenant comes only from the request; a non-editable setting cannot be set or reset;
no answer, error or log holds another tenant's data or a value of a setting the caller did not
ask for; errors map to the documented codes. Leave K1 to the gate (do not run it). Do not read `autobuild/reports/TSETS05.md` before
you have formed your own findings. Then append one row to the table of `autobuild/FABLE_OWED.md`,
in its format: `| TSET | TSETS05 | independent review of settings.module.get/set/reset (permissions, grant customize) done on Opus at high; Fable second look owed | autobuild/archive/TSET/FABLE_OWED.md |`.
