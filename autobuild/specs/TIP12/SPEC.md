# Spec of track TIP12: the unit's screens

Part 48, industry packs and the unit record (`docs/REQUIREMENTS.md` section 24). Design: `docs/design/part-48.md`; **read sections 12.1 (screens 1 to 3), 12.3, 4.4 and 10.5 of it.** 

Step ids are `TIP12S01` and so on. Migrations: none. Branch `claude/final-build-tip12`.
Needs: TIP2, TIP11, TIP14, TUI01 (its shell half; it lands first by itself).

## Where the track starts

- The blocks `list`, `detail`, `form`, `tabs` in `packages/blocks/src/blocks/`; boards 13, 17, 19, 24, 25.
- `module_panels` and `registerRecordPanel` (TIP14); pages `units` and `unit` in `templates/modules/unit/objects/pages.json` (TIP2, plain).
- Procedures `units.*` of TIP2.

## Rules that hold for every step

- Tenant data only through `getTenantDb`, writes only through `commitChange`, records only through the record store; new tenant tables begin with `tenant_id`, are protected, and have their line in `packages/db/src/tenant-tables.ts`, a row factory in `packages/db/test/tenant-rows.ts` and a case in K1; every job has its K1 case.
- **Neutral words** in code, data, keys and procedure names; an industry's word only in `packages/industry-packs/packs/` and `fixtures/` (check `neutral-words`, TIP1). Nothing in `templates/crm`.
- New feature keys start off and are in no plan. Every procedure and block names one, has its row in K2 and, when part 46 is merged, its class of design 4.4 in the assistant's list. Staff-only code only in the four staff packages.
- Money in minor units with a currency; no tax rate is typed or guessed; times in UTC, a calendar day in the legal entity's zone.
- An event never holds an amount, a name or an identifier. Ids from `newId()`.
- Before writing a piece that is not of this product, look for an installed package, then npm, then GitHub, under MIT, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL; nothing from the projects `docs/SPEC.md` section 4 names nor from n8n; say in the step report what was searched. A copied file gets its row in `THIRD_PARTY.md`.
- The owner's two documents are not in the repository. If you meet a PDF, do not copy, quote or add it; `docs/research/dealership/` is the only source.
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track; `pg_ctlcluster 16 main start` before a database command. Fix the code, never weaken a test.
- **Screens**: from design section 12 and the parts of `autobuild/designs/vanyre/`, with loading, empty, error, locked and not-connected states, at 360 px, by keyboard and screen reader (WCAG 2.2 AA), with `start` and `end`, texts from the catalog in English and `ar-XB`, one browser test per screen and a scan in both directions. Rights come from the server's `can`; the screen works out none. The shell, the menu's code and the tokens are not changed here (design 12.3). Everyday screens are blocks, settings and staff pages are routes. A picture of each finished screen goes on the owner's page (`docs/REQUIREMENTS.md` section 23).

## Requirements

- **Q48.1201 Cards in the list block.** `list` gets the way `cards` for any type with an attachment field: settings for picture, title, three lines and a badge; 4 across, 1 on a phone; pictures small and loaded when near; the way is kept with the view. A new block version with `migrate`; existing lists unchanged.
- **Q48.1202 The list of units.** Screen 1: filters, search by any identifier, ticking, *Move …*, *Change branch …* with the answer per unit.
- **Q48.1203 Intake.** Screen 2, block `unit_intake`: three questions, then the fields of the class; "You already have this" with open and take back; what was typed is never lost.
- **Q48.1204 The unit's page.** Screen 3: block `unit_head` with one main button (the next usual state of `UNIT_MOVES` and the pack), band for a hold, owner; panel `overview` with the fields of the class, "From before", identifiers, owners, readings.
- **Q48.1205 Hooks.** `useUnits()` in `packages/blocks/src/hooks.ts` and the runtime, and `setPanelClassReader` of TIP14 connected to `units.classes`; blocks get data only through it.
- **Q48.1206 Rights.** Every button from the server's `can`; a test asks each procedure for every role and compares. A person without costs sees nothing that hints at them.
- **Q48.1207 Three industries.** The three screens in the packs `vehicles` and `boats` and without a pack; in `services` none of them exists.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIP13, the screens of the unit | 0; 0 | `node tools/kpi/industry.mjs --only KIP13 --gate` |
| K4, moving between pages of the unit; K6 | their limits | `pnpm kpi:k4 --gate`, `pnpm kpi:k6 --gate` |
| Serious findings of the accessibility scan | 0 | `pnpm test:a11y` |

## What changes for people using the app

Companies with the module get the screens 1 to 3. The way `cards` is offered in the builder for every list.

## Frozen clauses changed

None.

## Browser time

`pnpm test:e2e` is at its limit (`autobuild/CHAIN.md`). This track has at most 60 seconds of it: one flow per file, all other states by component tests. The step that writes a file measures it and records the seconds; a file over its budget is made faster, the limit is never raised and no other file is slowed.

| File | At most |
| --- | --- |
| `e2e/units-list.spec.ts` | 15 s |
| `e2e/units-intake.spec.ts` | 15 s |
| `e2e/units-page.spec.ts` | 15 s |
| `e2e/a11y/units.spec.ts` | 15 s |
| Together | 60 s |

## Owns, and shared files

`packages/blocks/src/blocks/{unit_intake,unit_head}/`, `packages/blocks/src/panels/unit/overview*`, the list block's way `cards`; catalog `units.list`, `.intake`, `.page`.

## Out of scope

Costs and equipment (TIP3), checks (TIP7), scanning (TIP6), pictures beyond the field (part 51).

## Decisions taken by default

- Eight classes or fewer are shown as cards with an icon, more in a select.
- The state is changed by buttons, not by dragging on a board: a board of stages is part 50's.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. Every review is done by an agent that did not see the work. A review on Fable is done before the merge; when the account's Fable usage is above the limit of that section, it is done on Opus and written to `autobuild/FABLE_OWED.md`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIP12S01 | `useUnits` and the blocks' frame | build | hook, runtime, registry, catalogue | Opus, high | Opus, high | 1205 |
| TIP12S02 | Cards: settings and version | build | migration of settings, builder form | Opus, high | Opus, high | 1201 |
| TIP12S03 | Cards: drawing | ui | desktop, phone, keyboard, right to left | Opus, high | Opus, high | 1201 |
| TIP12S04 | List: filters and search by identifier | ui | screen 1 | Opus, high | Opus, high | 1202 |
| TIP12S05 | Moving many | ui | state and branch, answer per unit | Sonnet, medium | Opus, high | 1202 |
| TIP12S06 | Intake: first three questions | ui | screen 2, found again, take back | Opus, high | Opus, high | 1203 |
| TIP12S07 | Intake: fields of the class | ui | groups, left for later, errors | Opus, high | Opus, high | 1203 |
| TIP12S08 | Head of the page | ui | main button, band, owner | Opus, high | Opus, high | 1204 |
| TIP12S09 | Overview | ui | fields, identifiers, owners, readings | Opus, high | Opus, high | 1204 |
| TIP12S10 | Rights against the server | test | every role and procedure | Sonnet, medium | Opus, high | 1206 |
| TIP12S11 | Browser tests and scans | test | three files within their seconds, a11y | Sonnet, medium | Opus, high | 1202 1203 1204 |
| TIP12S12 | Three industries, measuring | test | KIP13, K4, K6 | Sonnet, medium | Opus, high | 1207 |
| TIP12S13 | Integration, acceptance and documents | accept | `main` merged, `pnpm verify`, `pnpm test:e2e`, KPIs, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, decisions | Sonnet, medium | Opus, high | all |
