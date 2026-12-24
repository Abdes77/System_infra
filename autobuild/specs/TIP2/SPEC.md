# Spec of track TIP2: the unit record on the server

Part 48, industry packs and the unit record (`docs/REQUIREMENTS.md` section 24). Design: `docs/design/part-48.md`; **read sections 2.3, 3.2, 4.4, 5, 6 and 10.2; 10.1 for what was promised of it.** The interface in design 10.2 is a promise to eight parts: a change of a name or shape is announced on the board.

Step ids are `TIP2S01` and so on. Migrations: tenant `4810` to `4819`. Branch `claude/final-build-tip2`.
Needs: TIP8, TIP9, T15D (typed tables with system columns; it brings T14F and T14N). `--early` is right on T15D's branch once its steps on the registry and on system writes are pushed.

## Where the track starts

- The registry of typed tables, `writeSystemColumns` and `insertSystemRows` are on `claude/final-build-t15d`: `packages/records/src/model/typed-tables.ts`, `packages/records/src/store/documents.ts`. Read there whether a table that is no document can have system columns written, and whether `insertSystemRows` runs `afterSave`.
- `packages/records/src/store/after-write.ts` is the one place after every write.
- `@erp/units` has the rules and the shared suite `unitsSuite`.
- `packages/server/src/schedule/holds.ts` shows a lock and a refusal that names the other holder.
- Side tables without roles of their own: `packages/server/src/comments` asks the record store first.

## Rules that hold for every step

- Tenant data only through `getTenantDb`, writes only through `commitChange`, records only through the record store; new tenant tables begin with `tenant_id`, are protected, and have their line in `packages/db/src/tenant-tables.ts`, a row factory in `packages/db/test/tenant-rows.ts` and a case in K1; every job has its K1 case.
- **Neutral words** in code, data, keys and procedure names; an industry's word only in `packages/industry-packs/packs/` and `fixtures/` (check `neutral-words`, TIP1). Nothing in `templates/crm`.
- New feature keys start off and are in no plan. Every procedure and block names one, has its row in K2 and, when part 46 is merged, its class of design 4.4 in the assistant's list. Staff-only code only in the four staff packages.
- Money in minor units with a currency; no tax rate is typed or guessed; times in UTC, a calendar day in the legal entity's zone.
- An event never holds an amount, a name or an identifier. Ids from `newId()`.
- Before writing a piece that is not of this product, look for an installed package, then npm, then GitHub, under MIT, Apache-2.0, BSD, ISC, Unlicense or PostgreSQL; nothing from the projects `docs/SPEC.md` section 4 names nor from n8n; say in the step report what was searched. A copied file gets its row in `THIRD_PARTY.md`.
- The owner's two documents are not in the repository. If you meet a PDF, do not copy, quote or add it; `docs/research/dealership/` is the only source.
- Gates: `autobuild/COORDINATION.md` section 7. Each step passes its own command and `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; one full `pnpm verify` ends the track; `pg_ctlcluster 16 main start` before a database command. Fix the code, never weaken a test.

## Requirements

- **Q48.201 The table.** `4810_unit.sql` and the registry entry exactly as design 3.2, with all columns of TIP3 and TIP7, `mapAll: true`, the guard of system columns, the indexes.
- **Q48.202 The side tables.** `4811_unit_sides.sql` as design 3.2, protected, restore kind `restore`, grants without `DELETE`.
- **Q48.203 The hook.** `registerTableHook(table, { afterCreate, afterUpdate, beforeRemove })` in `after-write.ts`, inside the write; for units: main identifier, first holding (`own` unless the caller says otherwise), title from its parts, branch move, class change (measure and main kind). A create by form, list, import, API or workflow gives a complete unit. A deleted unit frees its identifiers and is refused while a sale is open or a cost stands on it (`in_use`).
- **Q48.204 Identifiers.** `lockIdentifiers`, unique while in use, `identifier_taken` with the unit only when the caller may read it, release, main one; the same rule on every path.
- **Q48.205 Intake.** `receiveUnit(c, …)` and `intakeUnit(ctx, …)` as design 10.2: new, taken back, repeated; `already_ours`; one event `unit.received`.
- **Q48.206 Owner, state, branch, reading.** `changeUnitHolder`, `moveUnitState`, `moveUnitToBranch`, `addUnitReading`, each with its row of history, its event and its key; the order of locks of design 10.2; `for_sale_since` and `state_since` kept.
- **Q48.207 Reading.** `findUnits`, `unitHolder`, `unitHolders`, `unitForSale`, `unitType`; only what the caller may read.
- **Q48.208 Procedures.** The rows of design 4.4 marked TIP2, with named actions `move_state`, `change_holder`; up to 200 units per call, each judged alone.
- **Q48.209 The module layer.** `templates/modules/unit/`: type, fields, roles `unit_manager`, `unit_stock`, `unit_viewer` (the last two hide the tag `unit_cost`), pages `units` and `unit`, menu item, all texts with words; `extensible: ["unit"]`; `options` for class and state. Without a pack one neutral class.
- **Q48.210 The late ones.** Job `units.expected.late`: one notice per unit and day at most, to who may read it.
- **Q48.211 Import.** The CSV import that exists brings in 10,000 units with identifiers, class by its name in either language and branch; a second import of the same file makes none.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIP5: units beyond one for one identifier; unclear errors | 0; 0 | `node tools/kpi/industry.mjs --only KIP5 --gate` |
| KIP6: the list at 1,000,000 units, p95; find, p95 | at most 300 ms; at most 100 ms | `node tools/kpi/industry.mjs --only KIP6 --gate` |
| The shared suite `unitsSuite` on the real functions | all pass | `pnpm vitest run packages/server/test/units` |
| K1, K2, K3 | 0 leaks; all right; not worse | `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, `pnpm kpi:k3` |

## What changes for people using the app

Nothing until the module is put into a company; then a menu item with a plain list and page from the blocks that exist (TIP12 brings the good ones).

## Frozen clauses changed

`docs/contracts/records.md` 1.5, 1.8, 6.8, 6.9, 6.10; `docs/contracts/permissions.md` 6.1, 6.2 with `system-importers.allow.json` (`packages/server/src/units/system.ts`); `docs/contracts/tenancy.md` 1.4. Wording in design section 6.

## Owns, and shared files

`packages/server/src/units/**` (TIP3 and TIP7 add files and one export line each), `templates/modules/unit/**`, `packages/records/src/model/typed-tables/units.ts`.

## Out of scope

Costs, price history, sale periods and equipment (TIP3: only their columns are here), checks (TIP7), screens (TIP12).

## Decisions taken by default

- A unit without a class is refused; without a pack the class is the neutral one.
- Who creates a unit by hand owns it for the company; the drawer asks (TIP12).
- The unit's type is `unit` for every industry: one list, one page.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. Every review is done by an agent that did not see the work. A review on Fable is done before the merge; when the account's Fable usage is above the limit of that section, it is done on Opus and written to `autobuild/FABLE_OWED.md`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIP2S01 | Prove or add the system writes | build | test on a sample table with system columns; repair in `documents.ts` if missing | Opus, high | Opus, high | 201 |
| TIP2S02 | Tables and registry | build | `4810`, `4811`; migration check, restore manifest | Opus, high | Opus, high | 201 202 |
| TIP2S03 | The hook in the record store | build | contract clauses, a sample hook; K3 not worse | Opus, high | Opus, high | 203 |
| TIP2S04 | Identifiers and their lock | build | 8 writers, sorted locks | Opus, high | Opus, high | 204 |
| TIP2S05 | The hook of units | build | every way of creating and changing | Opus, high | Opus, high | 203 |
| TIP2S06 | Holdings and owner | build | `changeUnitHolder`, `unitHolder(s)` | Opus, high | Opus, high | 206 207 |
| TIP2S07 | States, branch, readings | build | three functions, events | Opus, high | Opus, high | 206 |
| TIP2S08 | Intake | build | new, back, repeated; `unit.received` once | Opus, high | Opus, high | 205 |
| TIP2S09 | The module layer | build | `templates/modules/unit/`; `module-layers`; in all three packs | Opus, high | Opus, high | 209 |
| TIP2S10 | Procedures | build | contract, matrix, classes | Opus, high | Opus, high | 208 207 |
| TIP2S11 | Import | test | 10,000 rows twice | Sonnet, medium | Opus, high | 211 |
| TIP2S12 | Job of late units | build | with its isolation case | Sonnet, medium | Opus, high | 210 |
| TIP2S13 | The shared suite on the real functions | test | `unitsSuite` | Sonnet, medium | Opus, high | 205 206 207 |
| TIP2S14 | Attacks and matrix | test | K1 cases 3 to 5, 9; K2 | Opus, high | Opus, high | 204 208 |
| TIP2S15 | Independent review of isolation and rights | review | design section 5, "TIP2" | - | Fable, high | 203 204 208 |
| TIP2S16 | Measuring | test | KIP5, KIP6 | Sonnet, medium | Opus, high | 204 207 |
| TIP2S17 | Integration, acceptance and documents | accept | `main` merged, `pnpm verify`, `pnpm test:e2e`, KPIs, `docs/ARCHITECTURE.md`, `docs/HOWTO.md` "Add a table hook", decisions | Sonnet, medium | Opus, high | all |
