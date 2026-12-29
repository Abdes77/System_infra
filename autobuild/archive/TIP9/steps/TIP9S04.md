# TIP9S04 · Holdings: whose a unit is, on which day, and what that decides

## Outcome

The rules about who holds a unit (one physical thing) over time are pure functions on a list of holdings: change of hands, whose it was on a day, in stock or on its way, days held, what a unit coming in
means, to which holding a cost belongs, an order called off, a sale undone. The money of a unit hangs on them, so they are proven against a calculation made day by day. Requirement Q48.904.

## Read

- packages/units/src/days.ts, src/holdings.ts, src/types.ts, src/refusal.ts, test/random.ts (written by S01)
- docs/design/part-48.md: D19 (lines 141 to 149), D21 "Which holding" (line 157), D27 (line 176); in 10.2 "`receiveUnit` puts a unit into the house" and "`orderUnit` for a unit we already know" (lines 599 to 604)

## Owns

- packages/units/src/days.ts, src/holdings.ts; packages/units/test/holdings*.test.ts, test/days.test.ts, test/reference-holdings.ts
- docs/DECISIONS.md: your lines at the end of the section `## Track TIP9: the pure rules of a unit`

## Do not change

- packages/units/src/index.ts, src/types.ts, src/api.ts, test/surface.test.ts: the fixed names; four other steps build on them

## Interfaces

```ts
// days.ts
function isDay(text: string): boolean;                         // a day that exists, YYYY-MM-DD
function daysBetween(from: string, to: string): number;        // whole days, by Date.UTC; UnitRefusal day_invalid
// holdings.ts: lists are oldest first, as unitHoldings gives them; nothing is changed in place
type Holder = { kind: HoldingKind; party: Subject | null; legalEntityId: string };
type HoldingChange = { onDate: string; to: (Holder & { id: string; unitId: string; receivedOn: string | null }) | null };
type HoldingOutcome = { ok: true; periods: UnitHolding[]; opened: string | null; closed: string | null }
  | { ok: false; reason: 'holding_overlap' | 'day_before_last' };
function applyHolding(periods: readonly UnitHolding[], change: HoldingChange): HoldingOutcome;
function holderAt(periods: readonly UnitHolding[], day: string): UnitHolding | null;
function holdingsOn(periods: readonly UnitHolding[], day: string): UnitHolding[];
function lastOwnHolding(periods: readonly UnitHolding[], of?: { legalEntityId?: string }): UnitHolding | null;
function holdingFor(periods: readonly UnitHolding[], day: string, holdingId?: string): UnitHolding;
function holderOf(holding: UnitHolding | null): UnitHolder;
function inStock(unit: { holding: HoldingValue; receivedOn: string | null }): boolean;
function inStockSince(unit: { holding: HoldingValue; acquiredOn: string | null; receivedOn: string | null }): string | null;
function onItsWay(unit: { holding: HoldingValue; receivedOn: string | null; state: UnitState }): boolean;
function daysHeld(holding: UnitHolding, until?: string): number | null;
type UnitPlace = { state: UnitState; holding: HoldingValue; party: Subject | null; legalEntityId: string | null; receivedOn: string | null };
type Arrival = 'intake' | 'arrival' | 'return' | 'already_ours' | 'other_holder' | 'is_here';
function arrivalOf(unit: UnitPlace | null, asked: Holder & { undoes?: Holder }): Arrival;
function orderRefusal(unit: UnitPlace | null): null | 'already_ours' | 'is_here';
function stateAfterArrival(state: UnitState | null, how: 'intake' | 'arrival' | 'return', kind: HoldingKind): UnitState;
function comingIn(from: UnitState, receivedOn: string | null, onDate: string): { how: 'arrival' | 'return' | null; receivedOn: string | null };   // a move to `received`
function stateAfterHolder(state: UnitState, to: HoldingKind | null, here: boolean): UnitState;
function callOffOrder(periods: readonly UnitHolding[], i: { onDate: string; hasCosts: boolean; newId: string }): HoldingOutcome | { ok: false; reason: 'not_on_its_way' };
function undoSale(holdings: readonly UnitHolding[], sales: readonly UnitSalePeriod[], periodId: string):
  { ok: true; holdings: UnitHolding[]; sales: UnitSalePeriod[]; holdingId: string } | { ok: false; reason: 'sale_not_last' | 'internal_sale' };
```

**Rules**
- **An undone holding stays in the list and counts for nothing**, in every function here. "Ours" means `own` or `consigned`. **The same holder** means the same kind, party and legal entity; for `own` the party is `null`.
- **Days.** `to` is the day a holding ended; the next may begin that same day, which is no overlap. `holderAt(day)`: the last holding in the list that began on or before the day, unless it ended before it (`null`); so on a day two share it is the later. `holdingsOn(day)`: all with `from` ≤ day ≤ `to`, both of a shared day.
- In every outcome `opened` is the id of the holding that is open now and was not before, `closed` the id of the one that was open and is no more, each `null` when there is none.
- `applyHolding`: closes the open holding on `onDate` and opens the new one (`to: null` only closes). Before the first day of the last holding: `day_before_last`; before the `to` of a closed last one: `holding_overlap`; a gap is allowed. The same holder, still open: `ok`, nothing changes, `opened` and `closed` are `null`; who needs a new holding of the same holder (ordered again, 10.2) closes first with `to: null` and then opens, both on the same day.
- `holderOf`: `own` gives `{ kind: 'own' }`; the others, a consigned one included (design 18), `{ kind: 'other', ownerTypeId, ownerId }`; no holding, or a `party` absent or `null`: `{ kind: 'unknown' }`.
- `lastOwnHolding`: the last one of ours; the totals of a unit are its. `holdingFor` (D21): the last of ours that began on or before the day; none: the first of ours; only for a unit that was never ours the same rule over all. With `holdingId` that one. `UnitRefusal` `holding_unknown`: the id is not in the list, is undone, or is not ours on a unit that once was ours; also an empty list.
- `inStock`: `own` and `receivedOn` set. `inStockSince`: the later of the two days while in stock, else `null`. `onItsWay`: `own`, no `receivedOn`, not `delivered`. All three take the values **of the unit**, never of a holding, whose own `receivedOn` stays after delivery: say so in their comments.
- `daysHeld`: `to` less the later of the holding's `from` and **its own** `receivedOn`; the same day is 0; 0 for one that never came, never negative; `null` while open and without `until`, else to `until`.
- `arrivalOf`, in this order. No unit: `intake`. **With `undoes`** (the holder of the sold holding): ours, here and in the state `sold`: `already_ours` (that is the work of `back`); the asked holder is not that one: `other_holder`; else `return`, also when the unit never left the house, or came back earlier without its sale being undone. Whether the sale can be undone is not judged here: the caller asks `undoSale` first, and its refusal wins, so a real buy-back is `sale_not_last` and a sale to a sister entity `internal_sale`. **Without:** state `delivered` or `archived`, or holding `none`: `return`. Here (`receivedOn` set): `own`: `already_ours`, whatever is asked; the same holder: `is_here`; else `intake`, it changes hands. Not here: the same holder `arrival`, else `other_holder`. The holding decides, not the state.
- `orderRefusal`: `null` for an unknown unit, one `delivered` or `archived` (also while our own holding is still open: it ends that day), one with `none`, or one of somebody else (`customer` and `stored` alike) that is not here; ours: `already_ours`; else (here in another's name) `is_here`.
- `stateAfterArrival`: `arrival`: `expected` becomes `received`, every other stays. `return`: `received`. `intake`: `received`, `in_preparation` and `ready` stay, `for_sale` and `reserved` stay when `kind` is ours; every other and an unknown unit: `received`.
- `comingIn`, for a state that becomes `received` by a move: from `expected` `arrival`, from `delivered` or `archived` `return`, each with `receivedOn` or, **only when that is empty**, `onDate`; from every other state `how` is `null` (no coming in, no event) and `receivedOn` stays as it is.
- `stateAfterHolder`: `delivered` always stays. `sold` stays when `to` is not ours or `null`; to a holding of ours it becomes `received` when here, else `expected` (bought back before it was handed over, or passed to a sister entity: no other move would lead on). Else, to `null`: `archived`. To a kind that is not ours, from `for_sale` or `reserved`: `received` when here, else `expected`. Else it stays.
- `callOffOrder` (ours, never received, now archived, or given to nobody by `changeUnitHolder`: one rule; but a unit in the state `sold` or `delivered` that is given to nobody is no order called off, there `applyHolding` with `to: null` only ends our holding, and the caller does not ask this function): the open holding is ours and without `receivedOn`, else `not_on_its_way`. When the one before it that counts is somebody else's (`customer` and `stored` alike) and ended on the day ours began, that holder has the unit again. Three outcomes, `closed` is ours in each: **without costs** ours is marked undone and theirs goes on (`to: null`), `opened` is its old id; **with costs** ours ends on `onDate` and a new one of theirs (same kind, party, entity) begins that day, its `receivedOn` `null` because the unit is not here, `opened` is `newId`; **nobody before** ours ends on `onDate`, `opened` is `null`. `hasCosts`: an entry stands that is neither taken back nor a taking back; expected ones count.
- `undoSale` (D19): the period is looked for first; unknown: `sale_not_last`. With `internal`: `internal_sale`, before anything else is judged, because after such a sale the last own holding is the sister entity's. Then it must be the last sale (`endReason` `sold`, not undone) of our last own or consigned holding, and nobody but its buyer has held the unit since: the buyer is the party of the first holding after ours, and every later one has that party; else `sale_not_last`; no holding after ours at all is fine, also when ours has ended. Then the period and all holdings after ours are marked undone, and ours is open again. Ours keeps its **first** `receivedOn`. `holdingId` is ours.

**Decided by default (a line each in docs/DECISIONS.md):**
- The last day belongs to a holding, and a shared day to the later one; a unit accepted and handed over on one day still has its own holding on it (part 55 books by that).
- `is_here` as a sixth answer: the unit stands here under the very holder asked. Nothing arrives, so no second `unit.received`.
- Bought while it is here and `sold`: the state becomes `received`, or no move would lead on.
- With `undoesSale`: `already_ours` for a unit that is `sold`, ours and here, whoever is asked; else `other_holder` when the holder asked is not that of the sold holding; else `return`. Who wants another one calls `changeUnitHolder` afterwards.
- **`received_on` of the unit is written only when it was empty**: a unit that comes back after `delivered` gets the new day and its age in stock starts again; a unit already here that changes hands (D19), or whose sale is undone before it left, keeps its day. 10.2's "in each case `received_on` is written" is read so. The holding's copy stays, so `daysHeld` stays right. TIP3's "stock as if never sold" means: in stock again.
- `customer` and `stored` are treated alike when a unit is ordered and when an order is called off: both say the unit is another's.
- A customer's unit that was for sale and never came is `expected`, not `archived`: it is still coming.

## Rules

- Pure and browser-safe: no `new Date(`, no `Date.now` (`Date.UTC` is allowed), only relative imports with `.ts`, erasable TypeScript. Neutral words: no industry's word anywhere (list: autobuild/specs/TIP1/SPEC.md line 180); not `company`, `contact`, `deal` as whole words in `src`.
- Builder rules 14 and 15 of autobuild/RULES.md: the rules are this product's own and the two helpers for days are a few lines of glue, so no search on npm or GitHub; nothing from n8n.
- Every test file starts with `// @vitest-environment node`. No single case takes over 1.5 s when the file runs alone. Generated cases count their differences in a variable and have one `expect` per block, not one per case.
- For the reviewer: read the report's `Verify:` line and the gate's results; do not repeat the full `pnpm verify` or the browser suites.

## Done when

- a `describe` named `TIP9-K1 holdings: 50,000 generated histories`, in blocks by seed, with a last case `counted 50,000` that proves the total from a counter (seeded with `mulberry32`, up to 8 changes in 90 days, with changes on one day, the same holder closed and opened again on one day, gaps, buy-backs, a unit passed to a sister entity, orders called off, undone sales and holdings, and further changes after each of them) finds 0 differences of `applyHolding`, `holderAt`, `holdingsOn`, `lastOwnHolding`, `holdingFor`, `callOffOrder`, `undoSale`, `inStockSince` and `daysHeld` from `test/reference-holdings.ts`; the reference keeps a plain log of what happened, replays it from the start for every question (an undone sale and an order called off are left out of the replay, with the buyer's holdings or our own), paints an array of days from it and counts them one by one; it has no import but `import type`, and is written before the code
- `arrivalOf` over **every** combination of holding (5), state (9), here or not, `undoes` absent, the same or another, and asked holder (own; own for another entity; the same party; another party; the same party with another kind), and `orderRefusal`, `stateAfterArrival`, `comingIn`, `stateAfterHolder` over all of theirs, against short tables written by hand in the test, one row per class of cases with wildcards; for `arrivalOf` the test proves that **every combination matches exactly one row**
- fixed cases by name for each rule and decision above, among them: our open holding closed and a new one of the same holder opened on the same day, that order called off, bought back, sold the same day, a gap, an order without `receivedOn`, called off with and without costs and without a customer, a sale undone with and without a changed holder and after the buyer stored it here, `sale_not_last` in each of its ways, an internal sale whose holder is already the sister entity (`internal_sale`), an order called off for a customer and for stored goods, the sale before an order that was called off undone, a bill older than the first holding and one dated while the buyer holds the unit
- no function changes its input (frozen lists in the tests); `isDay` refuses 30 February, and 29 February of a common year
- `node tools/db/ensure.mjs && pnpm vitest run packages/units` passes, your files in under 10 s together, no single case over 1.5 s; the two source files call `pending` no more (`grep -nw pending` on them finds nothing; the gate asks the same)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- one full `pnpm verify` (first `pg_ctlcluster 16 main start`; in the background, to its end) exits 0; the report has the line `Verify: exit 0`

## Out of scope

- Sums and margins (S06), writing holdings, events, `undoesSale` as a call (S07a, TIP2, TIP3), zones: the caller gives days already in the zone of the holding's legal entity.
