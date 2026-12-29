# Spec of track TIP2: the unit record on the server

Part 48, industry packs and the unit record (`docs/REQUIREMENTS.md` section 24). Design: `docs/design/part-48.md`; **read sections 2.3 (D26 and D27 with it), 3.2, 4.4, 5, 6 and 10.2; 10.1 for what was promised of it.** The interface in design 10.2 is a promise to eight parts: a change of a name or shape is announced on the board.

Step ids are `TIP2S01` and so on. Migrations: tenant `4810` to `4819`. Branch `claude/final-build-tip2`.
Needs: TIP8, TIP9, T15D (typed tables with system columns; it brings T14F and T14N). `--early` is right on T15D's branch once its steps on the registry and on system writes are pushed.

## Where the track starts

- The registry of typed tables is on `claude/final-build-t15d` (`packages/records/src/model/typed-tables.ts`, `store/document-locks.ts`). `writeSystemColumns` and `insertSystemRows` were a later step of T15D on 24 December 2026 (`store/documents.ts`, its Q15.45): look whether they are pushed, and then whether a table that is no document can have system columns written, and whether `insertSystemRows` runs `afterSave`.
- `packages/records/src/store/after-write.ts` is the one place after every write; `newRowAllowed` stands at its line 48, the unique keys at 49. In `write.ts` the row is locked in `authorize` (180, 436 to 439), numbers are given at 298, computed values at 301 to 319 and 526 to 539, the row is written at 367 and 577.
- `@erp/units` has the rules and the shared suite `unitsSuite`.
- `packages/server/src/schedule/holds.ts` shows a lock and a refusal that names the other holder.
- `packages/server/src/comments` asks the record store first; the side tables here go further and ask for the mirrored field.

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
- **Q48.202 The side tables.** `4811_unit_sides.sql` as design 3.2, protected, restore kind `restore`, grants without `DELETE`. The check `unit-sides`: their names in SQL only under `packages/server/src/units/`, a `select` there only in `read.ts` and `locked.ts` (design D16).
- **Q48.203 The hook.** `registerTableHook` in `packages/records/src/store/table-hooks.ts` with `locks`, `fill`, `after`, `removing`, **exactly at the places of the table in design D17**: locks before the row is locked; values into the row's own statement, before computed values and rules; side rows and refusals after `newRowAllowed` and before the unique keys. One row write, one version, one history row, a right search index. For units: main identifier, first holding (`own` from the day it is made, also while `expected`: it is ordered; `received_on` empty until it comes), title from its parts, branch move, class change (measure and main kind), `legal_entity_locked`. A create by form, list, import, API or workflow gives a complete unit. A deleted unit frees its identifiers and is refused while a sale is open or a cost stands on it (`in_use`).
- **Q48.204 Identifiers.** `lockIdentifiers(tx, values)`: tenant and normalised value without the kind, all at once and sorted, before any row; then the value is looked for and refused at once if in use, so nobody waits on the index; unique while in use; `identifier_taken` with the unit only when the caller may read it, and never before the permission check on the row; release, main one; a change of class that changes the main kind needs the identifier in the same call (`identifier_needed`); the same rule on every path.
- **Q48.205 Intake.** `receiveUnit(c, …)` and `intakeUnit(ctx, …)` as design 10.2: `orderUnit` for one on its way, with `expectedOn`, also for a unit that had left us (`already_ours`, `is_here`); `undoesSale` for a unit that comes back after a full credit: that sale and no other, the sold holding goes on (`undoesSale`, and the ending of a sale by `to: null`, are finished by TIP3, which has the table of sales; until then a call with `undoesSale` is refused as `not_available`); then the three cases of `how` (`intake`, `arrival`, `return`) with `already_ours`, `other_holder`, `repeated`, each combination of state, holding and here or not in a table test; an arriving unit keeps its holding, costs and sale; `holdingId` in the answer; one event `unit.received` with `how` (design D27), by every path on which a unit comes into the house.
- **Q48.206 Owner, state, branch, reading.** `changeUnitHolder`, `moveUnitState`, `moveUnitToBranch`, `addUnitReading`, each with its row of history, its event and its key; the order of locks of design 10.2; `for_sale_since` and `state_since` kept; a module's `in_preparation` or `ready` never takes a unit off sale (`stays`); reserved and sold from every state before a sale; `back`; `received_on` kept at a change of hands, emptied at `delivered`; archiving an own unit ends its holding, and an order called off gives the customer his back; `registerSaleOwner` (design D20a) with its member `awaitsReturn(tx, unitIds): Promise<Set<string>>`: `units.intake` by a person refuses such a unit with `sale_awaits_return` and names the sale (part 52, A48-52-3); `to: null` empties `received_on`, ends the sale and archives; `in_stock_since` in the same statement as what it follows from; `lockUnits`.
- **Q48.207 Reading.** `findUnits` (with `kind` and `released`), `unitClass`, `unitHolder`, `unitHolders`, `unitForSale` (with `expectedOn`, the day of the open expected holding; part 52, A48-52-4), `unitType`; **one reader, `readUnitSides` in `units/read.ts`**, hands out a side table only where the caller sees the field it mirrors (`SIDE_FIELDS`, design D16), hidden by a rule or a tag alike; `findUnits` answers nothing when `identifier` is hidden; `unitsJobCtx` for jobs, whose answers never go to a person.
- **Q48.208 Procedures.** The rows of design 4.4 marked TIP2, with named actions `move_state`, `change_holder`, `bring_in`; `sale_has_owner` from `units.move` and `units.setHolder` while a module owns sales, tested in K2 with a pretended owner on and off; up to 200 units per call, each judged alone.
- **Q48.209 The module layer.** `templates/modules/unit/`: type, fields, roles `unit_manager`, `unit_stock`, `unit_viewer` (the last two hide the tag `unit_cost`), pages `units` and `unit`, menu item, all texts with words; `extensible: ["unit"]`; `options` for class and state. Without a pack one neutral class.
- **Q48.210 The late ones.** Job `units.expected.late`: one notice per unit and day at most, to who may read it.
- **Q48.211 Existing stock.** `bringInUnits` and `units.bringIn` as design D26: state, whose, day acquired, received and on sale, in one change per unit, repeatable; the right `bring_in`; the CSV import that exists offers these columns for the type `unit` (`registerImportTarget`, a small list by table) to who has it. 10,000 units with identifiers, class by its name in either language, branch; the same file twice makes none; day received needed but for `expected`; stock age right on the first day, from the day received; `unit.received` with `how: "import"`. Without the right: units that are `expected`. The column of the purchase cost is added by TIP3.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| KIP5: units beyond one for one identifier; other errors than `identifier_taken`, changes by the form against `units.identifiers.set` and swaps included | 0; 0 | `node tools/kpi/industry.mjs --only KIP5 --gate` |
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

**S01 first, and pushed as soon as it is reviewed** (part 52, A48-52-5; decided by the chain session on 25 December 2026). Its functions for rows of the system have nothing to do with units: TSAL7 starts early on that commit. The need of TSAL7 stays TIP2; it merges only after TIP2 is in `main`.

Model and effort follow `autobuild/COORDINATION.md` section 13. Every review is done by an agent that did not see the work. A review on Fable is done before the merge; when the account's Fable usage is above the limit of that section, it is done on Opus and written to `autobuild/FABLE_OWED.md`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIP2S01 | Prove or add the system writes | build | test on a sample table with system columns; repair in `documents.ts` if missing | Opus, high | Opus, high | 201 |
| TIP2S02 | Tables and registry | build | `4810`, `4811`; migration check, restore manifest | Opus, high | Opus, high | 201 202 |
| TIP2S03 | The hook in the record store | build | contract clauses; a sample hook proves each place: refused before the right is judged never, one history row, values in the search index, lock before row; K3 not worse | Opus, high | Opus, high | 203 |
| TIP2S04 | Identifiers and their lock | build | 8 writers, sorted locks | Opus, high | Opus, high | 204 |
| TIP2S05 | The hook of units | build | every way of creating and changing | Opus, high | Opus, high | 203 |
| TIP2S06 | Holdings and owner | build | `changeUnitHolder`, `unitHolder(s)` | Opus, high | Opus, high | 206 207 |
| TIP2S07 | States, branch, readings | build | three functions, events, `registerSaleOwner` with `awaitsReturn` | Opus, high | Opus, high | 206 |
| TIP2S08 | Intake | build | `receiveUnit` with its three cases, `intakeUnit`, `unit.received` with `how`, once | Opus, high | Opus, high | 205 |
| TIP2S09 | Ordering, arrival and ordering again | build | `orderUnit` for a new and a known unit, `already_ours`, `is_here`, an order called off | Opus, high | Opus, high | 205 206 |
| TIP2S10 | The module layer | build | `templates/modules/unit/`; `module-layers`; in all three packs | Opus, high | Opus, high | 209 |
| TIP2S11 | Procedures | build | contract, matrix, classes | Opus, high | Opus, high | 208 207 |
| TIP2S12 | Bringing in existing stock | build | `bringInUnits`, right, event | Opus, high | Opus, high | 211 |
| TIP2S13 | The import's extra columns | build | 10,000 rows twice, with and without the right | Sonnet, medium | Opus, high | 211 |
| TIP2S14 | Job of late units | build | with its isolation case | Sonnet, medium | Opus, high | 210 |
| TIP2S15 | The shared suite on the real functions | test | `unitsSuite` | Sonnet, medium | Opus, high | 205 206 207 |
| TIP2S16 | Attacks and matrix | test | K1 cases 3 to 6, 9 to 11; K2, a row per side table | Opus, high | Opus, high | 204 207 208 |
| TIP2S17 | Independent review of isolation and rights | review | design section 5, "TIP2" | - | Fable, high | 203 204 207 208 211 |
| TIP2S18 | Measuring | test | KIP5, KIP6 | Sonnet, medium | Opus, high | 204 207 |
| TIP2S19 | Integration, acceptance and documents | accept | `main` merged, `pnpm verify`, `pnpm test:e2e`, KPIs, `docs/ARCHITECTURE.md`, `docs/HOWTO.md` "Add a table hook", decisions | Sonnet, medium | Opus, high | all |
