# TIP9S07a · `@erp/units/testing`: the stand-in

## Outcome

`createPretendedUnits()` is the whole `UnitsApi` in memory, with the refusals of the real one, so that parts 49, 50, 53, 54, 55 and 57 test against units (a unit is one physical thing a company buys and sells) before the server has them. The next step, by another agent, writes the shared suite that judges it. Requirement Q48.907, first half.

## Read

- packages/units/src/index.ts, src/api.ts, src/types.ts, src/refusal.ts, test/surface.test.ts, test/types/parts.ts, and the signatures and comments of the rule files S02 to S06 filled
- docs/design/part-48.md: D16 (from line 108), D18 to D23, D27 (lines 139 to 168, 176), the unit's fields (lines 201 to 231), 10.2 whole (lines 538 to 609), section 18 (lines 844 to 852; later than 10.2, it wins)
- docs/DECISIONS.md: the section `## Track TIP9: the pure rules of a unit` only, up to the next `## `

## Owns

- packages/units/src/testing/index.ts, src/testing/pretended.ts and helpers beside it (new); packages/units/test/testing/stand-in*.test.ts
- packages/units/package.json (the entry `"./testing": "./src/testing/index.ts"`), packages/units/test/surface.test.ts (that entry and its names), packages/units/test/types/parts.ts, packages/units/src/pending.ts (delete it)
- The rule files of S02 to S06 and their tests and references: **repairs only, with a test**, each named in the report under "Deviations"; the known ones are under "Repairs" below
- docs/DECISIONS.md: your lines at the end of the track's section

## Do not change

- packages/units/src/api.ts, src/types.ts: nine parts read them. Call the rule files, never copy a rule

## Interfaces

```ts
function createPretendedUnits<H extends UnitsHandles = UnitsHandles>(options?: PretendedOptions<H>): PretendedUnits<H>;   // the caller names its own handles
type UnitEvent = { name: string; payload: Record<string, unknown> };
type PretendedUnits<H extends UnitsHandles> = UnitsApi<H> & {
  ctx(o?: { hidden?: readonly string[] }): H['ctx'];              // a caller from whom these fields are hidden; anything else as ctx sees all
  fields(unitId: string): Record<string, unknown> | null;         // the unit's fields by the keys of design 3.2 (state, holding, holding_id, received_on, in_stock_since, days_held, cost_total …); every key is there, an empty field is null, never absent
  setAskedPrice(unitId: string, price: Money | null): void;       // a field of the record, no call of the api
  decideHold(holdId: string): void;                               // deciding a hold is a procedure of TIP7
  events(): UnitEvent[]; onEvent(listener: (e: UnitEvent) => void): () => void;   // in order
  snapshot(): unknown; restore(snapshot: unknown): void };        // for tests of "all or nothing" and of savepoints
```

It takes the handles as type parameters because readers and `unitsJobCtx` have `ctx` on both sides, so an api over `unknown` would not fit the server's; inside, handles are opaque, but for the mark `ctx()` puts on its own.

`PretendedOptions`: `type` (answered by `unitType`, default an object with the key `unit`; `null`: this workspace has no units), `classes: UnitClass[]` (default three neutral ones: a plain one, one without a measure, one that requires a field), `currencyOf(legalEntityId)` (default `EUR`), `convert(amount, to, day): Money | null` (default `null` for another currency),
`now(): Date` (default a fixed instant), `dayOf(at, legalEntityId)` (default the UTC day; "today" is always the day of the holding's legal entity), `newId()` (default a counter in the form of a UUID: in memory only, no such id reaches a database).

**How it behaves** (what the rule files say is not repeated here)
- Refusals are thrown as `UnitRefusal` before the first write; a refused call changes nothing. **The key comes first:** a second call with a key already used answers as the first did, with `repeated: true` (`setSalePrice`: `changed: false`), before anything is judged, `was` included; so for arrivals, `to: null` and `closeSalePeriod` too, which open no row of their own. A key counts per function: the same key in another function is a new call. `closeSalePeriod` and `addUnitReading` have no `repeated`: the second call gives the first answer unchanged. The id and the key of a field are the same text here.
- Reading goes through `sidesFor` and `withoutHidden`; lists take at most 200 ids (`too_many`). A day a caller gives (`onDate`, `from`, a cost's day) goes through `isDay` first, `day_invalid`: the rule functions do not judge it. The rule functions get the lists in full, never ones from which hidden members were taken out: `undoSale` compares parties. `lockIdentifiers` and `lockUnits` do nothing here and say so. `findUnits`: at most 10, those that only once had the number last, none for text that is too long.
- **The api asks `canMove` as `module`**; the procedure `units.move` (TIP2) asks as `person`, so a person's moves off sale and `sale_has_owner` never come from here.
- `receiveUnit`: with `undoesSale` `undoSale` is asked **first** and its refusal wins, then `arrivalOf` with the holder of the sold holding as `undoes`; without it `arrivalOf` alone; then `stateAfterArrival`. A new holding takes over the unit's `received_on` as its own copy; an arrival writes it into a holding that has none. An open sale period: `intake` treats it as `changeUnitHolder` does (below); an undone sale ends it as `withdrawn`, because the state becomes `received`. A known unit keeps its class and fields whatever `profile` says; `profile.usage` becomes a reading, identifiers it does not have are added. `unit.received` is raised once with its `how`, and held back in one case only: the call undoes a sale and the unit was already here (`received_on` was set).
- **`received_on` is written only when it was empty.** `moveUnitState` to `received` is a coming in (`comingIn`), with the day of today and the event, only from `expected` (`arrival`), `delivered` or `archived` (`return`); from every other state it is only a state. A unit already here that changes hands, or whose sale is undone before it left, keeps its day.
- `orderUnit`: `orderRefusal`; a holding of ours that is still open (delivered before its holder changed) is closed first on `onDate`, then the new one is opened, also for the same holder; a customer's open one ends that day; state `expected`, no event.
- `delivered` empties `received_on` and `in_stock_since`; so does **archiving**, whoever holds the unit. Archiving also ends our holding (own or consigned: a unit scrapped); for one that never came it is `callOffOrder`, as `changeUnitHolder` to `null` is, but not in the state `sold` or `delivered`: there `null` only ends our holding and, as always, empties `received_on` (D19).
- **After every change of holdings** (undone sales and orders called off included) these are worked out again from `lastOwnHolding`: `acquired_on` its first day, `disposed_on` its last day and `days_held` (both empty while it is open), and the cost totals of its entries; then `in_stock_since`. Empty for a unit that was never ours.
- **`sold_waiting`** (the `SaleNow` of `src/states.ts`): no period is open, and the last one of the present holding is sold, not undone, and was closed since the unit last left `sold` (or the unit never was `sold`). A finished sale of a unit that was delivered and came back is therefore `none`. Put this sentence at `SaleNow` as its comment too.
- `moveUnitState`: `canMove` with `backState`, `saleOnMove` for the period; `unitForSale` is `forSaleOf`. `sold` ends the period as sold with no price yet. `back` from `sold` marks the period undone and empties the sale on the unit; under an open hold it never lands in `for_sale`. A move to any state but `sold`, from a state other than `sold` or `delivered`, while the period is `sold_waiting`: when the move is allowed, the sale did not happen, so that period is marked undone and the sale on the unit emptied, before `saleOnMove` is asked.
- `openSalePeriod` with one open already answers that one, `repeated: true`. `closeSalePeriod` with `sold`: a period is open: it ends as sold with the price, `internal`, and `onDate` as `to` and `soldOn`; none is open, the unit is `sold` or `delivered` and the period of this sale has no price yet: the same members are written into it, over the day of the move, while the time it was closed stays that of the move (`sold_waiting` is judged by it); `from` becomes `onDate` when it is later than that. With `internal` this holds also when the unit has gone on to the sister entity already: the period without a price on our holding before the present one. The period of this sale has its price already: `closed: false`; else (never for sale) **it makes the period of one day (`onDate`) with the price**; the move to `sold` that follows finds `sold_waiting` and keeps it. **Both orders end alike.** With another reason and none open: `closed: false`.
- `changeUnitHolder`: `applyHolding`, `stateAfterHolder`; the holder it has already writes nothing and answers the present holding with `repeated: true`. An open sale period ends as `withdrawn` when the unit leaves our hands; when it goes from one holding of ours to another, it ends as `other` and a new one opens that day on the new holding with the present price, so that price and costs stay of one holding. After `undoesSale` it gives a **new** holding and leaves the undone sale undone.
- `addUnitCost` refuses a real `purchase`, `reverseUnitCost` the real one only (`purchase_has_its_own_way`). `setUnitPurchaseCost` as D21: replaces, `null` only takes back, the same amount and source writes nothing and answers the standing id with `repeated: true`, a person is refused while the owner is on (`purchase_has_owner`), an import where an entry of the kind ever stood (`purchase_exists`).
- `setSalePrice`: only a sold period that is not undone (`not_sold`), zero or less `amount_invalid`, another currency `other_currency`, `was` differs `price_changed`. `addUnitReading` for a class without a measure: `no_measure`.
- `unitMargin`: the holding is `lastOwnHolding`; its last sale period that is not undone, sold: `salePrice`, else the asked price; no period: `periodId: null`. A price in another currency is converted at the rate of `sold_on` (of today while unsold) **before** the sale readers are asked; without a rate none is asked and the state is `incomplete`. `null` when never ours, without a price, or when `cost_total` or the price it uses is hidden.
- A second owner, a scheme registered twice or one outside `SALE_NET_ORDER` throws at once. `holding_needed` and `period_locked` belong to a person's procedures: nothing here refuses by them.

**Decided by default (a line each in docs/DECISIONS.md):** each behaviour above that the design leaves open or that two sentences of it contradict: the key first and per function, what `sold_waiting` is, what a move to `received` is, when `received_on` is written, archiving a consigned unit like an own one, what is worked out again after a change of holdings, a sale that was closed and did not happen, `undoSale` before `arrivalOf`, both orders of a sale and the period of one day, the period that follows the holding, a known unit's profile, the same holder again, `no_measure`, which price the margin takes and when it is converted.

## Repairs of S02 to S06 (second reading of S06; do these first)

1. `expectedCosts` leaves out a taking back that is listed without its entry, though `total` holds it: `fee` real -100 with `reverses: 'gone'` and `work` expected 50, net 1000, give an outlook of 50 and an expected margin of 950; right are -50 and 1050 (`test/reference-costs.ts` says so already). Start from `totals.total` and add, per kind something is expected of, only what the expected sum exceeds the real one by. `byKind` stays as it is. That input is a fixed case, and the generated lists make such entries too.
2. Fixed cases for rules no test holds; the code is right in each: `undoSale` with two later holders of the same party id under different `typeId`s (`sale_not_last`); `mixed_holdings` and `other_currency` also when the entry concerned is taken back; `netOf` answers with the reader's own `scheme`; day 32 is `reading_invalid`; the 1,000 of `normaliseIdentifier` counts UTF-16 units; which code `reverseOf` gives for an entry that is both a taking back and taken back.

## Rules

- `src/testing` imports only the package's own files: no `vitest`, no `node:` module, no workspace package. No wall clock and no randomness: `now` and `newId` are options.
- Neutral words: no industry's word anywhere (list: autobuild/specs/TIP1/SPEC.md line 180); not `company`, `contact`, `deal` as whole words in `src`. An event holds ids and kinds, never an amount, a name or an identifier.
- Builder rules 14 and 15 of autobuild/RULES.md: a double of this product's own interface, so no search on npm or GitHub; reuse the rule files; nothing from n8n.
- Every test file starts with `// @vitest-environment node`. No single case takes over 1.5 s when the file runs alone.
- For the reviewer: read the report's `Verify:` line and the gate's results; do not repeat the full `pnpm verify` or the browser suites.

## Done when

The full `pnpm verify` takes 48 to 50 minutes in this container, not the four of the rules. Run it once, last, when everything else passes, with `run_in_background` and `timeout: 7200000` from the start (a shorter limit has cost two steps a second run), its log in a file of the scratchpad; meanwhile change nothing and run no other test.

- `test/testing/stand-in.test.ts` has a case for every bullet above, and for `snapshot`, `restore`, `onEvent`, `decideHold` and each option; cases on leaving and coming back check `state`, `holding`, `received_on`, `in_stock_since`, `acquired_on`, `disposed_on`, `days_held` and `cost_total` together
- `test/types/parts.ts` also assigns `createPretendedUnits<ServerLike>()` to the server-like `UnitsApi` of S01, without a cast
- `src/pending.ts` is gone and `grep -rnw pending packages/units/src` finds nothing (the gate asks the same)
- `node tools/db/ensure.mjs && pnpm vitest run packages/units` passes, the whole package in under 30 s
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- one full `pnpm verify` (first `pg_ctlcluster 16 main start`; in the background, to its end) exits 0; the report has the line `Verify: exit 0`

## Out of scope

- `unitsSuite` and its harness (S07b), the real functions (TIP2, TIP3), `bringInUnits` through a file, port files of other parts, documents (S08).
