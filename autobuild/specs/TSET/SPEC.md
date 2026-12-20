# Spec of track TSET: typed settings registry for modules

Part 37 (owner, 10 December 2026, "recycle as much as possible…"). Design:
`docs/design/part-37.md` (M1, M6, M9, 3, 4, 5); port list and overlaps:
`autobuild/designs/modules-cs.md`. Step ids `TSETS01` to `TSETS10`. Migrations: tenant `3790`,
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
  with `platform_api.module_setting_presets_of(p_preset)` (read) and staff writes through the
  staff side; as design 3.
- **Q37.122 Store and resolver.** `packages/server/src/settings-module/{store,resolver}.ts`: read a
  module's resolved settings for a tenant (default, then the tenant's preset from its plan
  (`presetOf(tenant)`), then the tenant's values), cached per request; write a tenant value through
  `commitChange` with audit; reset a value.
- **Q37.123 Procedures.** `settings.module.get({ module })` (declarations, resolved values, which
  layer each comes from), `.set({ module, key, value, expectedVersion })`, `.reset` (grant
  `customize`; only `tenantEditable` settings); staff `staff.settingPresets.list`, `.set`,
  `.remove` in `packages/server-admin`; feature `settings.module` (off).
- **Q37.124 Docs generation.** `pnpm settings:docs` writes `docs/SETTINGS.md` from the
  declarations; `pnpm check` fails when it is stale.
- **Q37.125 Isolation and permissions.** A tenant cannot write a preset or another tenant's value;
  a setting that is not `tenantEditable` cannot be set by a tenant; values are validated on write
  and on read (an invalid stored value falls back to the layer below and is reported).
- **Q37.126 No screen, no browser test; ported, recorded.**

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks; 1 tenant table, 1 platform table, 3 procedures | `pnpm kpi:k1 --gate` |
| K4 upgrade | passes with `3790`, `3791` | `pnpm kpi:k4 --gate` |
| KT1 registry | ported tests pass; resolving 200 settings for one tenant at most 5 ms after the first read | `pnpm test packages/settings-registry packages/server/test/settings-module` |
| Browser suite | 0 new tests | `git diff --stat origin/main -- e2e` empty |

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
| TSET | TSETS06 | A generic settings form per module drawn from the declarations (kind, limits, options), showing which layer each value comes from, with reset | `settings.module.*` |
| TSET | TSETS06 | Staff: presets per plan, per module | `staff.settingPresets.*` |

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TSETS01 | Package | build | `packages/settings-registry` ported (define, fields, validate, resolve, hash, docs); tests. Proven by `pnpm test packages/settings-registry`, `pnpm check` | opus, medium | opus, medium | Q37.120 |
| TSETS02 | Tables | build | Tenant `3790`, platform `3791` with functions; Drizzle; row factory. Proven by `pnpm db:migrate`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, medium | opus, high, independent (isolation; Fable owed) | Q37.121 |
| TSETS03 | Store and resolver | build | `settings-module/{store,resolver}.ts`; tests (KT1). Proven by the tests | opus, high | opus, medium | Q37.122 |
| TSETS04 | Tenant procedures | build | `settings.module.*`; feature; `effect`; isolation inputs; tests. Proven by the tests, `pnpm kpi:k1 --gate` | opus, medium | opus, high, independent (permissions; Fable owed) | Q37.123 |
| TSETS05 | Staff presets | build | `staff.settingPresets.*` in the staff packages; tests. Proven by the tests | opus, medium | opus, medium | Q37.123 |
| TSETS06 | Docs generation, screens recorded | build | `pnpm settings:docs`, the staleness check; UI_DEFERRED rows. Proven by `pnpm check` | sonnet, high | opus, medium | Q37.124 |
| TSETS07 | Hardening | harden | Attack cases of Q37.125. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate` | opus, high | opus, medium | Q37.125 |
| TSETS08 | Independent review | review | An agent on `opus` at `high` that saw none of the work; findings; `FABLE_OWED.md`. Proven by `node tools/checks/findings.mjs --closed TSETS08` | opus, high | — | Q37.125 |
| TSETS09 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; KT1; `e2e` untouched | opus, medium | opus, medium | all |
| TSETS10 | Documents | docs | `docs/HOWTO.md` ("Declare a module setting"), `docs/ARCHITECTURE.md`, `docs/BUILD_REPORT.md`, `THIRD_PARTY.md`. Proven by `pnpm verify` | sonnet, medium | opus, medium | Q37.126 |

Order: as listed; TSETS05 may run beside TSETS04.
