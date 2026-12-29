# TIP9S02 · States: which move a unit may make, and why not

## Outcome

`canMove` answers, for any two of the nine states of a unit (one physical thing a company buys and sells) and for a
person or a module asking, whether the move is allowed, and if not, the one reason. The server (track TIP2) and the
stand-in (S07a) both ask it, so there is one table of moves in the product. Requirement Q48.902.

## Read

- packages/units/src/states.ts, src/types.ts, src/refusal.ts, test/random.ts (written by S01)
- docs/design/part-48.md: D20, D20a, D23 (lines 151, 153 and 168) and "Allowed moves of the state" with the paragraph under it (lines 252 to 266), if a rule below is unclear

## Owns

- packages/units/src/states.ts; packages/units/test/states*.test.ts, test/reference-states.ts
- docs/DECISIONS.md: your lines at the end of the section `## Track TIP9: the pure rules of a unit`

## Do not change

- packages/units/src/index.ts, src/types.ts, src/api.ts, test/surface.test.ts: the fixed names; four other steps build on them

## Interfaces

```ts
type MoveTargets = { both: readonly UnitState[]; person: readonly UnitState[]; order: readonly UnitState[]; back: boolean };
const UNIT_MOVES: Readonly<Record<UnitState, MoveTargets>>;      // deeply frozen
type PackMoves = { hidden: readonly UnitState[]; forbidden: readonly (readonly [UnitState, UnitState])[] };
type MoveAsked = { by: 'person' | 'module'; holding: HoldingValue; arrived: boolean; onHold: boolean; pack?: PackMoves | null; saleOwned?: boolean;
  onlyFrom?: readonly UnitState[]; missing?: readonly string[]; backTo?: UnitState | null; holderChanged?: boolean };
type MoveRefusal = 'other_state' | 'same' | 'sale_has_owner' | 'stays' | 'not_allowed' | 'not_ours' | 'not_arrived' | 'on_hold' | 'fields_missing';
type MoveAnswer = { ok: true; to: UnitState } | { ok: false; reason: MoveRefusal };
function canMove(from: UnitState, to: UnitState | 'back', asked: MoveAsked): MoveAnswer;
function backState(history: readonly { from: UnitState | null; to: UnitState }[], now: { arrived: boolean; onHold: boolean }): UnitState | null;
function forSaleOf(unit: { state: UnitState; holding: HoldingValue; onHold: boolean; receivedOn: string | null } | null):
  { forSale: boolean; arrived: boolean; reason: null | 'not_found' | 'not_ours' | 'state' | 'on_hold' };
type SaleNow = 'open' | 'sold_waiting' | 'none';
function saleOnMove(to: UnitState, period: SaleNow): 'open' | 'keep' | 'withdraw' | 'sell' | 'none';   // what the move does to the sale period
```

**The table** (design 3.2; a pack can forbid, never add):

| From | To |
| --- | --- |
| `expected` | `received`, `for_sale` (advertised before it came), `reserved`, `sold`, `archived` |
| `received` | `in_preparation`, `ready`, `for_sale`, `reserved`, `sold`, `archived` |
| `in_preparation` | `ready`, `received`, `for_sale`, `reserved`, `sold`, `archived` |
| `ready` | `for_sale`, `reserved`, `sold`, `in_preparation`, `archived` |
| `for_sale` | `reserved`, `sold`, `archived`; by a person also `ready`, `in_preparation`, `received`, `expected` (taken off sale) |
| `reserved` | `sold`, `for_sale`, and `back` |
| `sold` | `delivered`, and `back` (a sale that fell through) |
| `delivered` | `received` (it comes back), `archived`; `expected` by `orderUnit` alone (ordered again) |
| `archived` | `received`, `expected` |

`both` is for either asker, `person` for a person only, `order` for `orderUnit` alone: `canMove` refuses it to both askers.

**The rules, in this order; the first that refuses gives the reason:**

1. `onlyFrom` is given and does not hold `from`: `other_state`. 2. `to` is `from`: `same`.
3. A person while `saleOwned` (a module owns sales, D20a): every move to or from `reserved` and `sold`, `back` included, and every move to `delivered`: `sale_has_owner`, also where the table would not allow it. A module is never refused by this.
4. A module asking for `in_preparation` or `ready` from `for_sale`, `reserved` or `sold`: `stays`. The unit stays on sale while it is prepared; this is no failure.
5. `not_allowed`: the move is not in the table for this asker; the pack hides the target or forbids the pair; `for_sale` to `expected` for a unit that has arrived. `back` from another state than `reserved` or `sold`, or without `backTo`.
6. `not_ours`: target `for_sale`, `reserved` or `sold`, or `archived` to `expected`, and the holding is not `own` or `consigned` (an ordered unit is `own` before it came); target `received` from `delivered` or `archived` with the holding `none`; `back` from `sold` with `holderChanged` or a holding that is not `own` or `consigned`.
7. `not_arrived`: target `delivered`, or `for_sale` to `ready`, `in_preparation` or `received`, for a unit that has not arrived.
8. `on_hold`: `onHold` and the target is `for_sale`, `reserved`, `sold` or `delivered`. 9. `fields_missing`: target `ready` or `for_sale` and `missing` is not empty.

**`back`** is judged by rules 1 to 6 as they name it, and by rule 8 for `backTo`; its answer has `to: backTo`. `backState(history, now)`, oldest first, works that out: the last state that is neither `reserved` nor `sold`, **and while a hold is open not `for_sale` either**; `expected` becomes `received` when the unit has come. Under a hold with no such state: `received` when it has come, else `expected`. Without a hold `null` when there is none.
`forSaleOf`: only the state `for_sale` is for sale; the reason is the first of `not_found`, `not_ours`, `state`, `on_hold`; `arrived` is `receivedOn` set.
`saleOnMove`: to `for_sale`: `open`, or `keep` when one is open. To `reserved` or `in_preparation`: `keep` when one is open, else `none`. To `sold`: `keep` for `sold_waiting`, else `sell` (the open period ends as sold; without one, one is made that begins and ends that day). To any other state: `withdraw` when one is open, else `none`.
`sold_waiting`: no period is open, and the last one of the present holding is sold, not undone, and was closed since the unit last left `sold` (or it never was): `closeSalePeriod` came before the move. A sale that is over is not waiting, so a second sale on the same holding gets a period of its own.

**Decided by default (a line each in docs/DECISIONS.md):**
- D20 says a person may move to `in_preparation` or `ready` "on purpose" also from `reserved` and `sold`; the table of 3.2, which the spec names as the measure, allows it only from `for_sale`. The table holds; from the others a person uses `back` first.
- `back` from `sold` passes over a reservation before it: a sale that fell through leaves no buyer.
- Neither an open hold nor a pack stops `back`: it undoes, and part 49 calls it while a credit note is posted. But D23 lets no unit go to `for_sale` under an open hold, and TIP7's KIP12 counts units past a hold with target 0, so `back` lands on the last state before the unit was for sale; a person puts it on sale again after the hold is decided.
- Off sale (person): `ready`, `in_preparation` and `received` only for a unit that is here, `expected` only for one that is not; the table alone would let a unit that never came be `received`.
- `received` from `delivered` or `archived`, and `expected` from `archived`, need a holding that is open; without one `receiveUnit` or `orderUnit` names the holder.
- **A person who moves a unit from `for_sale` to `in_preparation` does not end its sale period**: the design says so in as many words (line 266: "a move between `for_sale`, `reserved` and preparation does not"); it ends when the unit goes on to `ready`, `received`, `expected` or `archived`, and goes on when it comes back to `for_sale`.
- A unit sold without ever being for sale gets a period of one day, or its sale would have no price and could not be undone.
- The order of the reasons, which the design leaves open, and `onlyFrom` and `missing` judged here, so that there is one order.

## Rules

- Pure and browser-safe, only relative imports with `.ts`, erasable TypeScript. Neutral words: no industry's word anywhere (list: autobuild/specs/TIP1/SPEC.md line 180); not `company`, `contact`, `deal` as whole words in `src`.
- Builder rules 14 and 15 of autobuild/RULES.md: these rules are this product's own, so no search on npm or GitHub; nothing from n8n.
- Every test file starts with `// @vitest-environment node`. No single case takes over 1.5 s when the file runs alone. Generated cases count their differences in a variable and have one `expect` per block, not one per case.
- For the reviewer: read the report's `Verify:` line and the gate's results; do not repeat the full `pnpm verify` or the browser suites.

## Done when

- `test/states.test.ts` checks **all 81 pairs for both askers**, over every holding (5), arrived or not, on hold or not, `saleOwned` or not, something missing or not, against `test/reference-states.ts`: a second, simple calculation written from the table above as plain text rows (`'expected > received'` …) and separate `if`s, which imports nothing and is written before the code
- a `describe` named `TIP9-K1 states: 20,000 generated moves`, in blocks by seed, with a last case `counted 20,000` that proves the total from a counter (seeded with `mulberry32`; random packs, `onlyFrom`, `backTo`, `holderChanged`, `back`) finds 0 differences from the reference
- a property test: with any pack, the allowed moves are a subset of those without; no input changes, and `UNIT_MOVES` is frozen; `backState` (with and without a hold), `forSaleOf` and `saleOnMove` (all 27 pairs) have fixed cases for each rule
- `node tools/db/ensure.mjs && pnpm vitest run packages/units` passes, your files in under 5 s together; `src/states.ts` calls and names `pending` no more (`grep -nw pending` finds nothing; the gate asks the same)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- one full `pnpm verify` (first `pg_ctlcluster 16 main start`; in the background, to its end) exits 0; the report has the line `Verify: exit 0`

## Out of scope

- Writing a state, events, sale periods (S07a, TIP2, TIP3); registering the owner of sales.
