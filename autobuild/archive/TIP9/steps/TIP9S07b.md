# TIP9S07b · The shared suite: what the stand-in and the real functions must both do

## Outcome

`unitsSuite(harness)` is one list of cases that runs here on the stand-in and later, in tracks TIP2, TIP3 and TIP7, on the real functions: what passes on one and not on the other is a fault. You write it **from the design and the track's decisions, not from the stand-in's code**, so that it judges the stand-in and does not repeat it. Requirement Q48.907, second half.

## Read

- docs/design/part-48.md: D16 (from line 108), D18 to D23, D27 (lines 139 to 168, 176), the unit's fields (lines 201 to 231), "Allowed moves of the state" (lines 252 to 266), 10.2 whole (lines 538 to 609), section 18 (lines 844 to 852; later than 10.2, it wins)
- docs/DECISIONS.md: the section `## Track TIP9: the pure rules of a unit` only, up to the next `## `
- packages/units/src/api.ts, src/types.ts, src/refusal.ts; of `src/testing/pretended.ts` only the exported types, **until your cases are written**; then the rest, to repair it

## Owns

- packages/units/src/testing/suite.ts, src/testing/harness.ts (new), the lines for them in src/testing/index.ts and test/surface.test.ts; packages/units/test/testing/pretended.test.ts, test/testing/faults.test.ts
- packages/units/src/testing/pretended.ts and the rule files of S02 to S06: **repairs only, with a test**, each named in the report under "Deviations"
- docs/DECISIONS.md: your lines at the end of the track's section

## Do not change

- packages/units/src/api.ts, src/types.ts: nine parts read them

## Interfaces

```ts
type UnitsRegistrations<H extends UnitsHandles> = { purchaseOwner?: boolean; saleOwner?: boolean; saleNet?: Partial<Record<SaleScheme, SaleNetReader<H['ctx']>>> };
type UnitsHarness<H extends UnitsHandles> = { open(r?: UnitsRegistrations<H>): Promise<UnitsBench<H>> };   // exactly these registrations, and none of a case before
type UnitsBench<H extends UnitsHandles> = {
  api: UnitsApi<H>; close(): Promise<void>;                       // close puts back the registrations that were there before
  change<R>(work: (c: H['change'], tx: H['tx']) => Promise<R>): Promise<R>; ctx(o?: { hidden?: readonly string[] }): H['ctx'];
  // fields: every key of design 3.2 is there, an empty field is null, never absent
  fields(unitId: string): Promise<Record<string, unknown> | null>; events(): Promise<UnitEvent[]>;   // events since open
  setAskedPrice(unitId: string, price: Money | null): Promise<void>; decideHold(holdId: string): Promise<void>;
  newId(): string; party(n: 1 | 2): Subject; legalEntities: readonly [string, string]; branches: readonly [string, string];
  classes: { plain: string; withoutMeasure: string; requiring: { key: string; field: string; fieldKey: string } };   // field: the id of the required field, for profile.fields; fieldKey: its key, as in `missing`
  today: string; currency: string; otherCurrency: { withRate: string; withoutRate: string };
  convert(amount: Money, day: string): Promise<Money | null>;     // into `currency`, by the rate of the day
  codeOf(error: unknown): string | null };
type UnitsCase = { name: string; needs: 'unit' | 'money' | 'checks'; run(): Promise<void> };
function unitsSuite<H extends UnitsHandles>(harness: UnitsHarness<H>): UnitsCase[];
function pretendedHarness(): UnitsHarness<UnitsHandles>;           // a fresh stand-in per open, with a rate that changes from day to day
```

- Every case opens its own bench and closes it, also when it fails: no case depends on another or on the order.
- `needs: 'unit'` runs in TIP2, `'money'` when TIP3 has the tables, `'checks'` (holds) in TIP7. A `unit` case checks no cost, price, `cost_total` or sale period and does not use `undoesSale`; a life that has one of these is a second case, marked `money`, so that TIP2 still runs the cases on arrival and return.
- The cases do their own small comparisons, no `describe` or `it`: the package has no dependency. A test runs them with `for (const c of unitsSuite(h)) it(c.name, c.run)`.
- **The suite holds what the design states and what the track's section of docs/DECISIONS.md decides, and nothing else**; a case names its source in its name (`10.2`, `D19`, `TIP9`), so TIP2, TIP3 and TIP7 see what binds them. Where you read the design otherwise than a decision there, the decision holds; where neither says it, there is no case, and the report names the gap.

**The cases, at least 60:**
- every function that takes a key called twice, also for an arrival, `to: null` and `closeSalePeriod`, and with `was` that no longer fits; events once and without amounts; a refused call leaves fields and events as they were; more than 200 ids
- each `how` and each refusal of `receiveUnit`, `orderUnit` and `changeUnitHolder`; a known unit's profile; an order called off with and without costs, for a `customer` and for `stored`, and one that followed a delivery before the holder was changed (our old holding ends that day, also for the same holder); a unit sold before it came
- each reason `moveUnitState` can give to a module, `fields_missing` with the class that requires a field; `sale_has_owner` never, with the owner on
- **leaving and coming back**, each checking `state`, `holding`, `received_on`, `in_stock_since`, `acquired_on`, `disposed_on`, `days_held` and `cost_total`: delivered; delivered and returned; archived, ours and a customer's; scrapped; taken in while here; a move to `received` from `expected`, `delivered`, `archived` (day and event) and from `in_preparation` (neither); `undoesSale` after delivery (the new day, the event) for a unit that never left (the old day, no event), and for one that came back earlier without it (`return`, no event, an open period `withdrawn`); given to nobody while `sold` and never here (our holding ends, the state stays, no order called off); `sold` and back to us, or on to a sister entity, by `changeUnitHolder` (`received` when here, else `expected`)
- **selling**: the move first and `closeSalePeriod` first, each with and without an open period, all four with the same end, `soldOn`, `to`, `internal` and `salePrice` compared, with an `onDate` before today; closed as sold and then moved to another state (the period undone, no sale on the unit), and sold after that; a second sale on the same holding after a return; `back`; `undoesSale` with `internal_sale`, also when the holder is already the sister entity, and with `sale_not_last`; two part credits with `was`; our holding changed while on sale by `changeUnitHolder` and by `receiveUnit` with `intake` (`other`, a new period on the new holding), and to a customer (`withdrawn`)
- costs: a bill older than the order and one after the sale; one purchase cost by module, person and import in turn; taking back once; the margin in each `state`, with a price in another currency with a rate (that of `sold_on`, the readers see the converted price) and without one; each registration on and off
- **whole lives**, each checking all fields, the periods and the margin at its end: sold to a sister entity and undone (`internal_sale`, nothing changed); delivered and undone before the holder was changed; bought back, then undone (`sale_not_last`); ordered again and called off; consigned, bought while for sale, sold, undone
- hidden fields: members absent and `null` where there is none, `unitMargin` `null`, `[]` for costs; holds (`checks`): each of the four states refused, `back` under a hold does not land in `for_sale`, free again after the decision

**Decided by default (a line each in docs/DECISIONS.md):** the spec writes `unitsSuite(api)`; it takes a harness, because the real functions need a transaction, a caller and registrations that end with the case. `needs` has a third value for the holds of TIP7.

## Rules

- `src/testing` imports only the package's own files: no `vitest`, no `node:` module, no workspace package, no wall clock, no randomness.
- Where a case and the stand-in differ, read the design again and repair the one that is wrong; never change a case only because the stand-in answers otherwise. The report lists each difference and who was right.
- Neutral words: no industry's word anywhere (list: autobuild/specs/TIP1/SPEC.md line 180); not `company`, `contact`, `deal` as whole words in `src`.
- Builder rules 14 and 15 of autobuild/RULES.md: cases of this product's own rules, so no search on npm or GitHub; nothing from n8n.
- Every test file starts with `// @vitest-environment node`. No single case takes over 1.5 s when the file runs alone.
- For the reviewer: read the report's `Verify:` line and the gate's results; do not repeat the full `pnpm verify` or the browser suites.

## Done when

The full `pnpm verify` takes 48 to 50 minutes in this container, not the four of the rules. Run it once, last, when everything else passes, with `run_in_background` and `timeout: 7200000` from the start (a shorter limit has cost two steps a second run), its log in a file of the scratchpad; meanwhile change nothing and run no other test.

- `test/testing/pretended.test.ts` holds a `describe` named `TIP9-K2 shared suite on the stand-in` with only the loop over `unitsSuite(pretendedHarness())` and a last case `at least 60 cases`; all pass, none is skipped
- `test/testing/faults.test.ts` proves that the suite can fail: three planted faults (an api whose `receiveUnit` ignores the key, whose `unitSales` gives a hidden price as `null`, whose late costs go to the buyer's holding) each make at least one case fail, and the cases run in reversed order pass as well
- `node tools/db/ensure.mjs && pnpm vitest run packages/units` passes, the whole package in under 30 s
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- one full `pnpm verify` (first `pg_ctlcluster 16 main start`; in the background, to its end) exits 0; the report has the line `Verify: exit 0`

## Out of scope

- The real functions and their harness (TIP2, TIP3, TIP7), port files of other parts, documents (S08).
