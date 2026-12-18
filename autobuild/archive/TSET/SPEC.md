# Spec of track TSET: typed settings registry for modules

Part 37 (owner, 10 December 2026, "recycle as much as possible…"). Design:
`docs/design/part-37.md` (M1, M6, M9, 3, 4, 5); port list and overlaps:
`autobuild/designs/modules-cs.md`. Step ids `TSETS01` to `TSETS11` (planning, 17 December 2026: the package is two steps). Migrations: tenant `3790`,
platform `3791` (block `3790`–`3799`). Branch `claude/final-build-tset`. Suggested priority 4.

Needs, all merged: T00, T12A (staff roles as data, for the staff presets' permission). Port source
(rule 15): `packages/settings/src/{define,fields,validate,resolve,presets,docs,hash,access,target,
templates}.ts`, `server/{store,rows,service,resolver,presets,errors}.ts` and their tests, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1`. The source's catalogue (`registry/*`: persona,
qualification, scheduling and the rest) is not ported here; each module registers its own.

Words: a *setting* is one typed value a module reads (a number, a choice, a list, an object); its
*declaration* is its schema plus a plain description a form can be drawn from; *layers* are
platform default → staff preset → tenant value.

## Overlap

The configuration engine (T04: layered config objects, pages, roles) holds what a tenant builds;
feature keys and limits (T06C, prepared) hold what a plan allows. Module settings are neither: they
are a module's own knobs (the inbox AI's tone, the crawl's depth). The inbox tracks keep their
`jsonb` columns; moving them here is a later small change once both exist (design M6).

## Requirements

- **Q37.120 Package `@erp/settings-registry`.** Pure: `defineSetting({ module, key, field,
  default, scopes, tenantEditable, labelKey })`, the field builders (zod schema and form
  description from one call; `text`, `number`, `boolean`, `choice`, `list`, `object`, `money`,
  `duration`, `time`), `validate`, `resolve(declaration, layers)`, `hash` (stable value hash),
  `docs` (Markdown of every declared setting). Labels are catalog keys, never literal text. The
  source's `fields.test.ts`, `resolve.test.ts`, `hash.test.ts`, `docs.test.ts`,
  `entry.test.ts` pass.
- **Q37.121 Tables.** Tenant `3790_module_settings.sql`; platform `3791_module_setting_presets.sql`
  with `platform_api.module_setting_presets_of(p_preset)` (read), the column
  `platform.tenant_overrides.setting_preset` (a tenant's assigned named preset) read by
  `platform_api.module_setting_preset_name(p_tenant_id)`, and staff writes through the staff side;
  as design 3. A reset keeps a tombstone row so versions keep counting.
- **Q37.122 Store and resolver.** `packages/server/src/settings-module/{store,resolver}.ts`: read a
  module's resolved settings for a tenant (default, then the tenant's preset from its plan
  (`presetOf(tenant)`), then the tenant's values), cached per request; write a tenant value through
  `commitChange` with audit; reset a value.
- **Q37.123 Procedures.** `settings.module.get({ module })` (declarations, resolved values, which
  layer each comes from), `.set({ module, key, value, expectedVersion })`, `.reset` (grant
  `customize`; only `tenantEditable` settings); staff `staff.settingPresets.list`, `.set`,
  `.remove`, `.assign` (a named preset for one tenant) in `packages/server-admin`; feature
  `settings.module` (off).
- **Q37.124 Docs generation.** `pnpm settings:docs` writes `docs/SETTINGS.md` from the
  declarations; `pnpm check` fails when it is stale.
- **Q37.125 Isolation and permissions.** A tenant cannot write a preset or another tenant's value;
  a setting that is not `tenantEditable` cannot be set by a tenant; values are validated on write
  and on read (an invalid stored value falls back to the layer below and is reported).
- **Q37.126 No screen, no browser test; ported, recorded.**

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; `tenant.module_settings` and the 3 `settings.module.*` procedures covered (what `k1.mjs` counts; the platform table and the 2 functions are proven by `client-functions.test.ts` and `TSET attack 2`) | `pnpm kpi:k1 --gate` |
| K4 upgrade | passes with `3790`, `3791` | `pnpm kpi:k4 --gate` |
| KT1 registry | ported tests pass; resolving 200 settings for one tenant at most 5 ms after the first read | `pnpm test packages/settings-registry packages/server/test/settings-module`; `KT1=1 pnpm test packages/server/test/settings-module/resolver.test.ts` |
| Browser suite | 0 new tests | `git diff --stat origin/main...HEAD -- e2e` empty |

## What changes for people using the app

Nothing visible until a module declares settings; then administrators read and change them through
one API, and staff set presets per plan. No new screen.

## Frozen clauses changed

None.

## Out of scope

Moving existing settings (inbox, email, branding) onto the registry; per-unit or per-user layers;
every screen.

## Decisions taken by default

- The preset of a tenant is named by its plan (`plan:<key>`); staff may also assign a named preset
  per tenant (an override row).

## Screens for later

| Track | Step | What the screen must do | API procedures |
| --- | --- | --- | --- |
| TSET | TSETS07 | A generic settings form per module drawn from the declarations (kind, limits, options), showing which layer each value comes from, with reset | `settings.module.*` |
| TSET | TSETS07 | Staff: presets per plan and named presets, per module; assign one to a tenant | `staff.settingPresets.*` |

## Step outline

Corrected at planning (17 December 2026; `autobuild/plan.json` is authoritative): the package is
two steps; the independent review is kind `harden`; reviews of isolation and permission changes
run on Opus at high by an agent that did not see the work (Fable owed); the acceptance step reads
`docs/acceptance/suites.json` and leaves `pnpm test:e2e` to the closing (CHAIN step 6c).

| Step | Title | Kind | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- |
| TSETS01 | Package part 1: field builders, declarations, hash, `validateSetting` | build | opus, medium | opus, high | Q37.120 |
| TSETS02 | Package part 2: resolve through layers, `moduleView`, docs renderer | build | sonnet, high | opus, high | Q37.120, Q37.125 |
| TSETS03 | Tables: tenant `3790`, platform `3791`, two `platform_api` functions, `tenant_overrides.setting_preset` | build | opus, high | opus, high, independent | Q37.121 |
| TSETS04 | Store (tombstone reset, version rule under concurrency), per-request reader, registry; KT1 | build | opus, high | opus, high, independent | Q37.122, Q37.125 |
| TSETS05 | Tenant procedures `settings.module.*`, feature | build | opus, medium | opus, high, independent | Q37.123, Q37.125 |
| TSETS06 | Staff presets `staff.settingPresets.*` with `.assign` | build | opus, medium | opus, high, independent | Q37.121, Q37.123, Q37.125 |
| TSETS07 | `pnpm settings:docs`, the `settings-docs` check, screens recorded | build | sonnet, high | opus, medium | Q37.124, Q37.126 |
| TSETS08 | Hardening: 13 attack cases | harden | opus, high | — (covered by TSETS09) | Q37.125 |
| TSETS09 | Independent whole-track review | harden | opus, high | opus, high | Q37.125 |
| TSETS10 | Acceptance | accept | opus, medium | — | all |
| TSETS11 | Documents | docs | sonnet, medium | opus, medium | Q37.126 |

Order: as listed.
