# Spec of track TIP9: the pure rules of a unit

Part 48, industry packs and the unit record (`docs/REQUIREMENTS.md` section 24). Design: `docs/design/part-48.md`; **read sections 2.3, 3.2 (table of moves) and 10.2 of it.** So that nine parts can compile and test before the record exists.

Step ids are `TIP9S01` and so on. Migrations: none. Branch `claude/final-build-tip9`.
Needs: nothing; it can start now.

## Where the track starts

- There is no such package. Patterns: `packages/stock`, `packages/purchasing` (pure, no workspace import).
- Parts 49, 50, 53, 54, 55 and 57 wrote ports with stand-ins against names of design 10.2: this track gives them the real types.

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

- **Q48.901 Types.** `packages/units` (`@erp/units`), pure: `UnitState`, `HoldingKind`, `UnitCostKind`, `UnitHolder`, `UnitProfile`, `UnitCostEntry`, `UnitSalePeriod`, `UnitHolding`, `UnitMargin`, `Money`, **with the members of design 10.2**, and the interface `UnitsApi` with every function of design 10.2.
- **Q48.902 States.** `UNIT_MOVES`, `canMove(from, to, { by: "person" | "module", holding, arrived, onHold, pack })` with the reason (`stays`, `not_arrived` …) and `back`; with `saleOwned` a person's moves to and from `reserved` and `sold`, and to `delivered`, are `sale_has_owner` (design D20a); a pack only takes away; all 81 pairs, for both askers, tested against the table of design 3.2.
- **Q48.903 Identifiers.** `normaliseIdentifier(value)`: letters and digits, upper case, compatible characters made plain, at most 64; `checkDigit(name, value)` for `iso3779` and `iso10087` (names of TIP1's list; the arithmetic is only here), each with its source; a wrong digit is a warning, never a refusal, since old units have none.
- **Q48.904 Holdings.** `applyHolding(periods, change)`: opens, closes, refuses an overlap and a day before the last; `holderAt(periods, day)`; bought back, sold the same day, a gap; **an ordered unit is own from the day of the order, without `receivedOn`**; `inStock` = own and received; `arrivalOf(unit, asked)` gives `intake`, `arrival`, `return`, `already_ours` or `other_holder` for every combination of holding, state and here or not (design 10.2); `holdingFor(periods, day, holdingId?)`, the holding a cost belongs to (design D21): never none, and never the buyer's once the unit was ours; `inStockSince`, the later of acquired and received while own and here; `daysHeld` from the holding's own days; `onItsWay` (own, not received, not delivered); an order called off gives a customer's holding back (design 10.2); an undone holding counts for nothing; `undoSale(periods, holdings, periodId)` with `sale_not_last` (design D19).
- **Q48.905 Readings.** `judgeReading(last, next)`: accepted always, `lowerThanLast`; measure and unit words; decimals as text, never floating point.
- **Q48.906 Costs and margin.** `totalsOf(entries)`: real, expected, over = real less all expected, empty while nothing is expected; `reverseOf(entry)` with the same rate, holding and negated converted amount, refused for a taking back; totals of one holding only; `marginOf({ net, costs })` in whole minor units, so far and expected (each kind with the larger of the two); `SALE_NET_ORDER` with `netOf(readers)`: the first that is not `null`; `tax_open` when one fails, and when a scheme before the answering one has no reader, unless the answer is `from: "posted_invoice"` (design D22); another currency without a rate gives `incomplete`, never a wrong sum.
- **Q48.908 Mirrored fields.** `SIDE_FIELDS`, the map of design D16 as data, with `sidesFor(visibleFields)` and `withoutHidden(entry, visibleFields)`: a hidden member is absent, a missing value `null`.
- **Q48.907 Stand-in.** `@erp/units/testing`: `createPretendedUnits()`, the whole `UnitsApi` in memory with the same refusals, for the tests of the other parts; TIP2 runs one shared suite (`unitsSuite(api)`) on it and on the real one.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| Pairs of states, days and identifiers judged wrongly over 100,000 generated cases against a second, simple calculation in the test | 0 | `pnpm vitest run packages/units` |
| The shared suite on the stand-in | all pass | the same |

## What changes for people using the app

Nothing.

## Frozen clauses changed

None.

## Owns, and shared files

`packages/units/**`.

## Out of scope

Tables, records, procedures (TIP2, TIP3).

## Decisions taken by default

- Days held count the day of buying and not the day of selling.
- A lower reading does not change the stored last reading; a person can correct it.

## Step outline

Model and effort follow `autobuild/COORDINATION.md` section 13. Every review is done by an agent that did not see the work. A review on Fable is done before the merge; when the account's Fable usage is above the limit of that section, it is done on Opus and written to `autobuild/FABLE_OWED.md`.

| Step | Title | Kind | Produces, proven by | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| TIP9S01 | Types, package, `UnitsApi`, `SIDE_FIELDS` | design | exports fixed | Opus, high | Opus, high | 901 908 |
| TIP9S02 | States | build | 81 pairs | Sonnet, medium | Opus, high | 902 |
| TIP9S03 | Identifiers and readings | build | normalising, check digits with sources; decimals and lower readings | Sonnet, medium | Opus, high | 903 905 |
| TIP9S04 | Holdings | build | 50,000 generated histories | Sonnet, medium | Opus, high | 904 |
| TIP9S06 | Costs and margin | build | sums in BigInt | Sonnet, medium | Opus, high | 906 |
| TIP9S07a | Stand-in | build | `createPretendedUnits`, its own tests | Sonnet, medium | Opus, high | 907 |
| TIP9S07b | Shared suite | test | `unitsSuite`, at least 60 cases written from the design, planted faults | Opus, high | Opus, high | 907 |
| TIP9S08 | Integration, acceptance and documents | accept | `pnpm test:e2e`, KPIs, the builder's full `pnpm verify`, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, decisions | Sonnet, medium | Opus, high | 901 |
