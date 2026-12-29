# TIP9S01 · Package `@erp/units`: types, `UnitsApi`, `SIDE_FIELDS`, every export fixed

## Outcome

`packages/units` (`@erp/units`) exists, is registered everywhere a package must be, and its public
names and signatures are final. A *unit* is one physical thing a company buys, sells, repairs or
stores. Nine other parts write code against these types before the server has units, so the types
must fit what they call. The side-field map (Q48.908) is finished here. The rule files of steps
S02 to S06 exist with final signatures and a body that throws; each of those steps then fills one
file, and nobody edits `index.ts` again.

## Read

- docs/design/part-48.md: D16 (line 108, with its table), D20a to D22 (lines 153 to 166), D26 (line 174), section 10.2 (lines 538
  to 609), the row on `saleNet` in 10.6 (line 666), and section 18 (lines 844 to 852; it is later than 10.2 and wins)
- The section "Interfaces" of autobuild/steps/TIP9S02.md, TIP9S03.md, TIP9S04.md and TIP9S06.md: the signatures to declare, exactly as written there
- packages/stock/package.json, packages/stock/tsconfig.json, packages/stock/src/index.ts (the pattern)
- packages/purchasing/test/imports.test.ts, packages/purchasing/test/surface.test.ts,
  packages/experiment-rules/test/pure.test.ts (tests to adapt)
- .dependency-cruiser.cjs lines 1 to 125, 172 to 200 and 283 to 292; tools/checks/layout.mjs lines 8 to 57
- packages/records/src/contract.ts lines 120 to 130; packages/db/src/contract.ts lines 1372 to 1379

## Owns

- packages/units/** (new); one entry each in tools/checks/layout.mjs and .dependency-cruiser.cjs;
  packages/server/package.json (one dependency line); pnpm-lock.yaml (by `pnpm install`)
- docs/DECISIONS.md: a new last section `## Track TIP9: the pure rules of a unit` with your lines

## Interfaces

**Registration.** `tools/checks/layout.mjs`: `'units'` in `packages`. `.dependency-cruiser.cjs`:
`'packages/units'` in `folders`; `'packages/units': []` in `allowed`; `T('units')` in the list of
`packages/server`; `if (f === 'packages/units') continue;` beside the line of `packages/stock` (not even
the script SDK's types). `packages/server/package.json`: `"@erp/units": "workspace:*"`, then `pnpm install`.
Vitest, turbo and the workspace find the package by themselves: add nothing there. No feature key.

**Files.** `package.json` as `packages/stock` (exports only `"."`; S07a adds `./testing`), `tsconfig.json`
with `include: ["src", "test/types"]`. `src/types.ts` (plain types and constants), `src/api.ts` (`UnitsApi`),
`src/refusal.ts`, `src/side-fields.ts`, `src/index.ts`, and the rule files `src/states.ts` (S02),
`src/identifiers.ts` and `src/check-digit.ts` (S03), `src/days.ts` and `src/holdings.ts` (S04), `src/readings.ts` (S03),
`src/costs.ts` and `src/margin.ts` (S06): each declares its own types and functions as in that step's brief, with the body
`return pending('TIP9S0n', arg, …)`; `src/pending.ts` has `pending(step: string, ...used: unknown[]): never`, which throws.
These bodies are this step's agreed product, not finished work: say so in the report. S07a deletes
`src/pending.ts` and proves none is left. **Written out in full here**, frozen, because types come from them: `SALE_NET_ORDER`, `CHECK_DIGITS`,
`IDENTIFIER_LIMIT`, `UNIT_MEASURES`, `MEASURE_UNITS` (values in the briefs of S03 and S06). Only `UNIT_MOVES` stays for S02: its final type and an
empty frozen value, cast, with the comment `pending: TIP9S02`. `index.ts` names every export (never `export *`), values and types.

**`src/types.ts`** (members of design 10.2, days `YYYY-MM-DD`, times ISO in UTC, no other member):
`Money`, `Subject = { typeId: string; id: string }`, `LocalizedText = Record<string, string>`,
`FieldValue = string | number | boolean | Money | string[]`, `UnitIssue` (the members of `ValidationIssue`),
`UNIT_STATES` and `UnitState` (`expected`, `received`, `in_preparation`, `ready`, `for_sale`, `reserved`, `sold`, `delivered`,
`archived`), `HOLDING_KINDS` and `HoldingKind` (`own`, `consigned`, `customer`, `stored`), `HoldingValue = HoldingKind | 'none'` (a row has four values, the unit's field five),
`UNIT_COST_KINDS` and `UnitCostKind` (`purchase`, `work`, `part`, `outside`, `goods`, `transport`, `fee`, `cover`, `storage`,
`commission`, `other`), `UnitMeasure = 'distance' | 'hours' | 'count'`, `UnitHolder`, `UnitProfile`, `UnitClass`, `UnitHolding`,
`UnitCostEntry`, `UnitSalePeriod`, `UnitMargin`, `UnitHow = 'intake' | 'arrival' | 'return' | 'import'`, and
`BringIn = { row: number; profile: UnitProfile; identifiers: { kind: string; value: string; main?: boolean }[]; branchId: string | null;
legalEntityId: string; holder: UnitHolderAsked; state: 'expected' | 'received' | 'in_preparation' | 'ready' | 'for_sale'; acquiredOn: string;
receivedOn?: string; forSaleOn?: string; purchaseCost?: Money }` (from D26), with
`UnitHolderAsked = 'own' | { kind: 'consigned' | 'customer' | 'stored'; party: Subject }`.

**`src/refusal.ts`**: `class UnitRefusal extends Error { readonly code: UnitRefusalCode; readonly unitId?: string }` (erasable TypeScript: no parameter properties), and `UNIT_REFUSAL_CODES`, frozen:
`identifier_taken` (with `unitId` when the caller may read that unit), `identifier_needed`, `identifier_too_long`, `already_ours`, `other_holder`, `is_here`, `holding_overlap`, `day_before_last`, `holding_unknown`, `not_on_its_way`, `legal_entity_locked`,
`sale_not_last`, `internal_sale`, `sale_has_owner`, `not_sold`, `price_changed`, `amount_invalid`, `amount_too_large`, `other_currency`, `purchase_has_its_own_way`, `purchase_has_owner`, `purchase_exists`, `already_reversed`, `is_reversal`,
`mixed_holdings`, `holding_needed`, `period_locked`, `no_measure`, `reading_invalid`, `day_invalid`, `in_use`, `not_found`, `too_many`, `not_available`.
A refusal is **thrown**, before the first write, so that a caller may catch it inside its transaction; the server throws this same class. **Answered**, not thrown, are only `moveUnitState`, `moveUnitToBranch`, `closeSalePeriod`, `setSalePrice`'s `changed` and `addUnitReading`'s `lowerThanLast`. Write this into the file's comment.

**`src/api.ts`**: `UnitsHandles = { ctx; change; tx; db; schema; type }` (all `unknown`) and
`UnitsApi<H extends UnitsHandles = UnitsHandles>` with **every function of design 10.2 as a property with a function type**, in the
design's order and with its answers, `H['ctx']` for `ctx`, `H['change']` for `c`, `H['tx']` for `tx`, `H['schema']` and `H['type']`
for `unitType`; plus the text's `unitHolders(ctx, unitIds, at): Promise<Map<string, UnitHolder>>`,
`unitsJobCtx(tx, why: string): H['ctx']`, and what section 18 adds:
`unitsJobChange(tx, db, { why, requestId }): H['change']`; `unitReadings(ctx, unitId, { from? }): Promise<{ measure: string; amount: string; at: Date }[]>`;
`moveUnitState` takes `onlyFrom?: readonly UnitState[]` and answers `UnitMoved = { moved: true; reason: null; from: UnitState } | { moved: false; reason: 'same' | 'stays' | 'not_allowed' | 'on_hold' |
'not_ours' | 'not_arrived' | 'other_state'; from: UnitState } | { moved: false; reason: 'fields_missing'; from: UnitState; missing: string[] }`. `receiveUnit`, `orderUnit` and `intakeUnit` take
`holder: UnitHolderAsked`; `orderUnit` only `own` or `consigned`, no `undoesSale`, and `expectedOn?`; the elided members of `intakeUnit` are those of `receiveUnit`
without `unitId` and `key`, and it answers `{ unitId, repeated }`. Where 10.2 writes a member without a type, take the type the same member has elsewhere (`unitId: string`, `source: Subject`, `kind` with the kinds of `UnitHolderAsked`).
The registrations in code are members too: `registerPurchaseOwner({ module, isOn })`, `registerSaleOwner({ module, isOn })` with `isOn: (ctx: H['ctx']) => boolean | Promise<boolean>`, and
`registerSaleNet(scheme: SaleScheme, reader: SaleNetReader<H['ctx']>)` (types of S06; the reader's answer must have `from`). `source.line` is text. A type parameter is how a package without a workspace import names the server's
`SchemaView`, `RecordTypeDef`, transactions and `ctx`: TIP2 binds them; `Money`, `FieldValue`, `LocalizedText` and `UnitIssue` are copied as shapes, which TypeScript takes as the same.

**`src/side-fields.ts`** (Q48.908, finished in this step). `SIDE_FIELDS` is frozen data, one entry per side table of D16:

| Side table | Field | Members with a field of their own |
| --- | --- | --- |
| `unit_identifiers` | `identifier` | |
| `unit_holdings` | `holding` | `party`: `holder_person` **and** `holder_company` |
| `unit_readings` | `usage_amount` | |
| `unit_moves` | `branch` | |
| `unit_states` | `state` | |
| `unit_costs` | `cost_total` | |
| `unit_prices` | by kind: `asked` → `asked_price`, `sale` → `sale_price` | |
| `unit_sale_periods` | `for_sale_since` | `salePrice`: `sale_price`; `firstPrice`, `lastPrice`: `asked_price` |
| `unit_equipment` | `equipment_count` | |
| `unit_holds`, `unit_lookups` | `on_hold` | |

`VisibleFields = ReadonlySet<string> | readonly string[]`. `sidesFor(visibleFields): { tables: SideTable[]; priceKinds: ('asked' | 'sale')[] }`:
the tables shown, in the map's order; `unit_prices` is among them when one of its kinds is. `withoutHidden<T extends object>(table: SideTable, entry: T, visibleFields): T`:
a copy; **only the members the map names for that table** are touched: one with a hidden field is deleted (the key is absent, not `undefined`), a
visible one that is absent or `undefined` becomes `null`. An entry of another table with a member of the same name is left as it is. D16's last rule, "proposed values only for fields the
caller sees" (`unit_lookups`), is no row of the map, because there each value has a field of its own: say so in the map's comment, with the words that TIP7 leaves out every value whose field is not in `visibleFields`.

**Tests**: `test/imports.test.ts` (relative imports inside `src` only; and every `test/reference-*.ts` has no import but `import type`, so
that a second calculation cannot share code), `test/surface.test.ts` (the exact names, `"sideEffects": false`, no dependency),
`test/pure.test.ts` (as experiment-rules, without `src/testing/`), `test/side-fields.test.ts` (every table with its field alone, all, none; every
member absent and `null`; a `party` in an entry of another table untouched), `test/random.ts` (`mulberry32`, copied from packages/stock/test/generate.ts, for the later steps),
`test/types/parts.ts` (compiled only): for parts 49, 50, 53, 54, 55 and 57 the calls they write, with a pretend server's handles:
`receiveUnit`/`orderUnit`/`setUnitPurchaseCost`/`changeUnitHolder` with `to: null` (49); `moveUnitState` with `onlyFrom`, reading `from`, `addUnitCost` of
`transport` (50); `unitSales`, `unitMargin`, `registerSaleNet`, an expected `cover` (53); `unitHolder`, `unitReadings`, `addUnitReading`, `unitsJobChange` (54);
two `goods` entries with one `source` with `line` (55); `unitCostEntries` with `base: null` (57); and, with `@ts-expect-error`, that a wrong handle and a reader whose answer has no `from` do not compile.

**Decided by default (a line each in docs/DECISIONS.md):** of the packages `server` may import this one from now on, so that the ports of nine parts do not each edit the same line (`apps/client` and `apps/admin` may anyway, through the loops of .dependency-cruiser.cjs); others when they need it. `party` needs both holder fields: D16 says "or", 10.2 "and", and an
answer that went by the kind of party would tell it. `UnitsApi` has type parameters for the server's types, and holds also what 10.2 names outside its code block (`unitHolders`, `unitsJobCtx`, `unitsJobChange`, `unitReadings`, the three registrations). Section 18 wins over 10.2.
Refusals are one thrown class with a closed list of codes. `BringIn` is spelled out from D26. Rule files start with bodies that throw, so that the steps behind do not share a file.

## Rules

- Pure: no clock, no randomness, no I/O, no `node:` module, no package, no workspace import; relative imports with `.ts`; erasable TypeScript only.
- **Neutral words** in code, comments, strings and tests: no industry's word (the list: autobuild/specs/TIP1/SPEC.md line 180); `company`, `contact` and `deal`
  as a whole word in `src` are refused by `pnpm check` (`holder_company` is fine).
- Builder rules 14 and 15 of autobuild/RULES.md: nothing here is generic, so no search on npm or GitHub; reuse the tests and `mulberry32` named above. Nothing from n8n.
- Every test file starts with `// @vitest-environment node`. No single case takes over 1.5 s when the file runs alone. Generated cases count their differences in a variable and have one `expect` per block, not one per case.
- For the reviewer: read the report's `Verify:` line and the gate's results; do not repeat the full `pnpm verify` or the browser suites.

## Done when

- `pg_ctlcluster 16 main start` and `node tools/db/ensure.mjs && pnpm vitest run packages/units` passes
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (`test/types/parts.ts` is compiled)
- every signature of the four "Interfaces" sections stands in its file, and `index.ts` exports each name; `test/surface.test.ts` lists them
- one full `pnpm verify`, run in the background to its end, exits 0, and the report has the line `Verify: exit 0`
- the report says which bodies still throw, by step, and lists any member where the design left a type open

## Out of scope

- Any rule of S02 to S06, `@erp/units/testing` (S07a, S07b), docs/ARCHITECTURE.md and docs/HOWTO.md (S08), tables, records, procedures (track TIP2).
