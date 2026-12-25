# TIP9S06 · Costs and margin: whole minor units, and never a wrong sum

## Outcome

What a unit (one physical thing) has cost, how far that is over what was expected, and what is earned with it, are worked out in one place, exactly, for the costs of one holding. Where a rate or a tax answer is missing the result says so and shows no guess. Requirement Q48.906.

## Read

- packages/units/src/costs.ts, src/margin.ts, src/types.ts, src/refusal.ts, test/random.ts (written by S01)
- docs/design/part-48.md: D21 and D22 (lines 155 to 166), the row on `saleNet` in 10.6 (line 666)
- packages/stock/src/cost.ts (sums in `BigInt` in this repository; the pattern, not to import)

## Owns

- packages/units/src/costs.ts, src/margin.ts; packages/units/test/costs*.test.ts, test/margin*.test.ts, test/reference-costs.ts
- For "Repairs" below only: packages/units/src/states.ts, src/identifiers.ts, src/readings.ts, src/holdings.ts; test/states*.test.ts, test/reference-states.ts, test/identifiers.test.ts, test/check-digit.test.ts, test/reference-identifiers.ts, test/readings.test.ts, test/holdings*.test.ts, test/reference-holdings.ts
- docs/DECISIONS.md: your lines at the end of the section `## Track TIP9: the pure rules of a unit`

## Do not change

- packages/units/src/index.ts, src/types.ts, src/api.ts, test/surface.test.ts: the fixed names; four other steps build on them

## Interfaces

```ts
// costs.ts
type UnitCostTotals = { total: Money; expected: Money | null; over: Money | null; incomplete: boolean;
  byKind: Partial<Record<UnitCostKind, { total: Money; expected: Money | null }>> };   // a kind is there when an entry of it stands
function totalsOf(entries: readonly UnitCostEntry[], currency: string, holdingId?: string): UnitCostTotals;
function expectedCosts(totals: UnitCostTotals): Money | null;
function stands(entry: UnitCostEntry): boolean;                 // neither taken back nor a taking back
function reverseOf<T extends UnitCostEntry>(entry: T, i: { id: string; at: string; note?: string }): T;
// margin.ts
const SALE_NET_ORDER = ['margin', 'consignment', 'ordinary'] as const;   // written by S01
type SaleScheme = (typeof SALE_NET_ORDER)[number];
type SaleNet = { net: Money; scheme: string; from: 'rules' | 'posted_invoice' };
type SaleNetReader<C = unknown> = (ctx: C, sale: { unitId: string; gross: Money; onDate: string }) => Promise<SaleNet | null>;
type NetAnswer = { net: Money; scheme: string | null; taxOpen: boolean };
function netOf<C>(readers: Partial<Record<SaleScheme, SaleNetReader<C>>>, ctx: C, sale: { unitId: string; gross: Money; onDate: string }): Promise<NetAnswer>;
function marginOf(i: { holdingId: string; periodId: string | null; currency: string; net: NetAnswer; costs: readonly UnitCostEntry[] }): UnitMargin;
```

**Costs** (`base` is the amount in the currency of the holding's legal entity, `null` while there is no rate; `amount` may be in any currency and is never added up)
- `totalsOf` adds the `base` amounts **of one holding**: with `holdingId` only its entries; without it, entries of more than one holding are `UnitRefusal` `mixed_holdings`. A base in another currency than `currency` is `other_currency`. `total` is the sum of the real entries (what the field `cost_total` holds; 0 for none), `expected` of the expected ones, `over` is `total` less **all** expected.
- `expected` and `over` are `null` while no expected entry **stands**, also when all of them were taken back: with 0 the whole total would look like too much. Expected entries are not used up by real ones. In `byKind` the same per kind.
- `incomplete` is true when an entry that stands has `base: null`; its amount is then in no sum. An entry and its taking back without a rate are worth zero together and make nothing incomplete.
- `expectedCosts`: per kind with a standing expected entry **the larger of real and expected**; every other kind counts its real sum, a negative one too; added up; `null` while nothing is expected.
- Sums run in `BigInt`; an amount that is no safe integer is `amount_invalid`, a result that is none `amount_too_large`. Never `-0`.
- `reverseOf`: a copy with the id, time and note given (`note` absent: `null`), `amount` and `base` negated (`base: null` stays), `reverses` the entry's id, `reversed: false`, and everything else the same: kind, expected, holding, legal entity, day, source, and whatever a caller's row has besides, such as rate and day of the rate (hence `T`; `UnitCostEntry` itself has no rate).
  Refused: a taking back (`is_reversal`), an entry taken back already (`already_reversed`).

**The net price** (D22). `netOf` asks the readers **in the order of `SALE_NET_ORDER`**. The first answer that is not `null` counts; `null` means "not mine".
- A reader that throws ends the asking: tax open, never the next one's answer.
- An answer while a scheme that stands **before** it in the list has no reader: tax open, unless the answer is `from: 'posted_invoice'` (it read the scheme from the posted invoice of this very sale).
- Nobody answers: tax open. **Tax open** is `{ net: gross, scheme: null, taxOpen: true }`: the whole price, shown with "tax not yet taken off". An answer is `{ net, scheme, taxOpen: false }`.
- A key in `readers` that is not in the list throws a `RangeError` at once.

**The margin.** `marginOf` gives `UnitMargin` in `currency`. `costs` is the total of the entries of `holdingId` (others in the list are left out), `margin` is `net` less costs; `expected` is `{ costs: expectedCosts, margin: net less it }`, `null` while nothing is expected.
- `state`: `incomplete` when the net price is in another currency than `currency`, or a cost stands without a rate; else `tax_open` when `taxOpen`; else `complete`. `scheme` is that of `net`.
- `incomplete` shows no margin: `margin` and `expected.margin` are `null`, and `net` is `null` when it is the price that has no rate. `costs` stays the sum of what is known, since `UnitMargin` has no empty one. The caller converts the price **before** it asks `netOf`, at the rate of `sold_on` (of today while unsold); without a rate it asks no reader and passes the price as it is, which is `incomplete`. Nothing is converted here.

**Decided by default (a line each in docs/DECISIONS.md):**
- The readers get the price already in the currency of the holding's legal entity, and answer in it: a tax on the margin compares the price with a purchase in that currency.
- With tax open the margin is still a figure, of the whole price, marked by the state, as D22 says; `incomplete` comes before `tax_open`, because it has no figure at all.
- D22's "each kind with the larger of the two" is for kinds something is expected of; else a negative real entry (part 55 moves value off a unit with one) would vanish from the outlook.
- An expected entry of 0 is an expectation. A taking back has the day of the entry it takes back. Mixed holdings are refused and not silently added.

## Repairs of S02, S03 and S04 (found by a second reading; do these first, each with a test that fails before it)

1. `normaliseIdentifier` takes quadratic time on a long run of combining marks (`'A' + '\u0301\u0316'.repeat(80_000)`: 13 s), because the limit is judged last. A raw text of more than 1,000 UTF-16 units is refused with `identifier_too_long` before anything is done with it (a constant inside the file, not exported). Test: that string is refused, by `normaliseIdentifier`; and `checkDigit` answers it as it answers any text that is too long today. Decision line: more than 1,000 blanks or signs are refused too, where the answer was `''`.
2. The letters U+115F and U+1160 (and U+3164, U+FFA0, which NFKC maps to U+1160) show nothing: they are dropped. `'ABC\u3164'` gives `'ABC'`, `'\u3164'` gives `''`. The composing of Korean letters otherwise stays: `'\u1100-\u1161'` still gives one letter.
3. `'\u1e9e1'` and `'\u00df1'` meet, both `'SS1'` (lower case before upper case, without a locale). Twice is still once.
4. Fixed cases the tests lack: `'i\u0307'` gives `'\u0130'`, `'\u0390'` gives `'\u03aa'`; a source check like the one `readings.test.ts` has for `parseFloat`, against `toLocaleUpperCase` and `toLocaleLowerCase`. `test/reference-identifiers.ts` follows 1 to 3, written on its own.
5. `readings.test.ts`: a higher reading at the **same** time becomes the last one (the code is right, no test holds it).
6. `readings.ts`: a time that cannot be (month 13, day 45, hour 24, minute 60) is `reading_invalid`; ranges in the pattern are enough, no `Date`.
7. `canMove` with `back` from `reserved` to `for_sale` is `not_ours` when the holding is neither `own` nor `consigned`, as the named move is (design 3.2 makes no exception for `back`): in `src/states.ts`, in `test/reference-states.ts` written on its own, and one fixed case.
8. A case in `test/states-rules.test.ts`: in `UNIT_MOVES` only `delivered` has an `order` target, and it is `['expected']`.
9. `callOffOrder` finds the owner of an ordered unit that was passed on before it came: today customer Anna 01-01..01-05, own of entity 1 01-05..01-07 and own of entity 2 from 01-07, both never received, called off on 01-09, leaves the unit with nobody. It walks back over adjoining holdings that count, are ours and were never received, to the holding of somebody else that ended on the day the first of them began. When any was walked over, the outcome is the one "with costs": ours ends on `onDate` and a new holding of the owner (`newId`, `receivedOn` `null`) begins that day. With none between, everything stays as it is. The reference is changed on its own, a fixed case holds it, and a decision line says it (design 10.2: "a customer who held the unit until then holds it again").
10. `undoSale` does not take two later holders whose `party` is absent or `null` for one buyer: more than one holding after ours and a buyer without a party is `sale_not_last`. With one later holding nothing changes. A fixed case.
11. Fixed cases no test has: `onItsWay` of a `consigned` unit that never came is `false`; the same party id under another `typeId` is another holder; a holding with `party: null` against a named party opens a new holding.

## Rules

- Pure and browser-safe, only relative imports with `.ts`, erasable TypeScript, no floating-point arithmetic on money, no tax rate typed anywhere. Neutral words: no industry's word anywhere (list: autobuild/specs/TIP1/SPEC.md line 180); not `company`, `contact`, `deal` as whole words in `src`.
- Builder rules 14 and 15 of autobuild/RULES.md: adding and comparing whole minor units is glue around this product's own rules, so no search on npm or GitHub; conversion stays in `@erp/money`, which the caller uses; nothing from n8n.
- Every test file starts with `// @vitest-environment node`. No single case takes over 1.5 s when the file runs alone. Generated cases count their differences in a variable and have one `expect` per block, not one per case.
- For the reviewer: read the report's `Verify:` line and the gate's results; do not repeat the full `pnpm verify` or the browser suites.

## Done when

The full `pnpm verify` takes 48 to 50 minutes in this container, not the four of the rules. Run it once, last, when everything else passes, with `run_in_background` and `timeout: 7200000` from the start (a shorter limit has cost two steps a second run), its log in a file of the scratchpad; meanwhile change nothing and run no other test.

- fixed cases for every rule above by name: nothing expected, over and under, a negative entry of a kind with and without an expectation, taken back with and without a rate, all expected ones taken back, an entry without a rate, two holdings, two currencies, sums past 2^53, each kind larger once as real and once as expected, `reverseOf` refused twice, extra members kept
- `netOf` over **every** combination of the three readers (absent, `null`, answers from rules, answers from the posted invoice, throws: 125 cases) against a table worked out in the test by other means; the readers after the one that counts, or that failed, are not called
- a `describe` named `TIP9-K1 costs: 20,000 generated lists of entries`, in blocks by seed, with a last case `counted 20,000` that proves the total from a counter (seeded with `mulberry32`; two holdings, missing rates, takings back, amounts up to 10^12) finds 0 differences of `totalsOf`, `expectedCosts` and `marginOf` from `test/reference-costs.ts`, which works in plain `BigInt` with one separate filter and sum per rule (never one pass over the list), has no import but `import type` and is written before the code
- `node tools/db/ensure.mjs && pnpm vitest run packages/units` passes, your files in under 8 s together, no single case over 1.5 s; the two source files call `pending` no more (`grep -nw pending` on them finds nothing; the gate asks the same)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- one full `pnpm verify` (first `pg_ctlcluster 16 main start`; in the background, to its end) exits 0; the report has the line `Verify: exit 0`

## Out of scope

- Which holding a cost belongs to (S04), rates and conversion, who may see costs (S07a and TIP3 answer `null` for the whole margin before any reader is asked), one purchase cost per holding, the readers themselves (TFIN5, TBUY4, ordinary tax).
