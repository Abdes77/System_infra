# TAB2S05b · The arithmetic: from an invoice to rows, from rows to a value

## Outcome

Two pure files turn Stripe's objects into revenue rows and revenue rows into the value of a unit. They pass every story and agree with the generator's own arithmetic in 2,000 histories. They read no clock, no database and no network.

This step needs nothing of the tracks TAB1 and TAB7.

## Read

- autobuild/steps/TAB2-common.md, autobuild/steps/TAB2-money.md (the specification)
- packages/server/test/billing/revenue-stories/{shapes,invoices,windows}.ts; the types of tools/kpi/revenue-histories.ts (`History`, `Expected`), not its arithmetic: you must reach the numbers from the rules
- packages/money/src/{index,convert,rates,pick}.ts; packages/server/src/money/rates.ts lines 60 to 185 (`referenceRows`, `referenceCandidate`)
- packages/db/src/contract.ts: `RevenueRowInput`, `RevenueEntry`

## Owns

- packages/server/src/billing/revenue-amounts.ts, packages/server/src/billing/revenue-window.ts, packages/server/test/billing/{revenue-amounts,revenue-window}.test.ts, packages/server/test/billing/revenue-types.ts (new)
- `rateToScaled` added to the exports of packages/money/src/index.ts; one exported function added to packages/server/src/money/rates.ts (below), whose other behaviour stays as it is

## Do not change

- packages/server/test/billing/revenue-stories/**, revenue-stories.test.ts, tools/kpi/revenue-histories.ts and its test: frozen; they define this step. If one is wrong by the rules, report `STATUS: BLOCKED` with the working.

## Interfaces

```ts
// revenue-amounts.ts
/** `total` shared out over `weights` so that the parts add up to it (M5). */
export function shareOut(total: bigint, weights: readonly bigint[]): bigint[];
/** The rows of a paid invoice (M1 to M6); empty when it gives none. `lines` is every line. */
export function invoiceRows(invoice: Stripe.Invoice, lines: readonly Stripe.InvoiceLineItem[]): RevenueRowInput[];
/** The rows of a refund or dispute of that invoice's charge (M7 to M9). `amount` is positive, tax included. */
export function returnRows(source: 'refund' | 'refund_failed' | 'dispute' | 'dispute_won', id: string, amount: number, invoice: Stripe.Invoice, lines: readonly Stripe.InvoiceLineItem[]): RevenueRowInput[];
// revenue-window.ts
export type CountedEntry = Pick<RevenueEntry, 'amountMinor' | 'currency' | 'paidAt' | 'periodFrom' | 'periodTo'>;
/** M10 to M12. `rateOn(from, day)` answers the rate from `from` to the goal's currency, or null. */
export function countedMinor(entries: readonly CountedEntry[], window: { seenAt: string; afterHours: number; currency: string }, rateOn: (from: string, day: string) => Rate | null): number | null;
/** The entries that belong to a unit (M13). */
export function entriesOfUnit(entries: readonly RevenueEntry[], unit: { unit: string; seenAt: string }): RevenueEntry[];
// packages/server/src/money/rates.ts
/** The ECB reference rate of the pair on a day, from the shared cache; null without one or when it is more than 7 days older. */
export function referenceRateOn(platform: PlatformApi, from: string, to: string, day: string, now?: () => Date): Promise<Rate | null>;
```

- All sums in `BigInt`; a value leaves as a safe integer or the function throws a `RangeError`. No division of JavaScript numbers anywhere in the two files.
- `referenceRateOn` is built from `referenceRows`, `referenceCandidate` and `isStale` of that file and of `@erp/money`: no second copy of the cross rate. Its first caller comes in a later step.
- Subscription id and paid time of an old event shape are not needed here: the invoice always comes from the SDK's pinned version.

## Done when

- `node autobuild/steps/tab2-checks.mjs named 'MS01..28|WS01..12|2,000 histories|adds up to the total|rounding in proportion' packages/server/test/billing/revenue-amounts.test.ts packages/server/test/billing/revenue-window.test.ts` passes: every story is one case titled with its id; the rows of 2,000 generated histories equal the rows of `expectedOf`, and the values made from those rows equal its `values`; 1,000 random cases each from packages/ads-signals/test/random.ts with a fixed seed (`fast-check` is not installed on this branch; add no package): the parts of `shareOut` add up to the total, no part is a whole unit away from its exact share, scaling all weights changes nothing
- a case titled `rounding in proportion` shows that the lines of an invoice of 1.00 in three equal parts give 34, 33 and 33
- `referenceRateOn`: direct, inverted, crossed, 7 and 8 days old, unknown currency; `pnpm test packages/money packages/server/test/money` passes with no existing test changed
- `node autobuild/steps/tab2-checks.mjs types packages/server/test/billing/revenue-types.ts` passes: that file keeps `RevenueRowInput` and the stories' `RevenueRow` equal, both ways
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- Calls to Stripe, the database, the webhook (TAB2S05c), the goal of a test (a later step).
