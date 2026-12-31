# TAB2S10a · The generator of histories and its own arithmetic (KTB 10)

## Outcome

`tools/kpi/revenue-histories.ts` makes, from a seed, one history of companies that pay, change seats, get money back and are deleted, in Stripe's shapes, together with the right rows and the right value of each unit, worked out by its own arithmetic. It is written before the code it will judge and by another agent, so an error in one shows as a difference. TAB2S10b runs 1,000 of these histories against the real code.

This step needs nothing of the tracks TAB1 and TAB7.

## Read

- autobuild/steps/TAB2-common.md, autobuild/steps/TAB2-money.md (rules and Stripe's fields; do not open the SDK's type files)
- packages/server/test/billing/revenue-stories/{shapes,invoices,windows}.ts (made by TAB2S01a: the builders to use, and the answers your arithmetic must give)
- packages/ads-signals/test/random.ts (a seeded random source; use it, write no other)

## Owns

- tools/kpi/revenue-histories.ts, tools/kpi/test/revenue-histories.test.ts (new)

## Do not change

- packages/server/test/billing/revenue-stories/** and revenue-stories.test.ts: frozen since TAB2S01a. A story your arithmetic contradicts: check both by hand; if the story is wrong report `STATUS: BLOCKED` with the working.

## Interfaces

```ts
export interface History {
  seed: number;
  companies: readonly { key: string; person: string; subscription: string; signedUpAt: string; deletedAt: string | null }[];
  /** What Stripe would hold in the end, ready to be planted in the stand-in. */
  stripe: { invoices: Stripe.Invoice[]; lines: Record<string, Stripe.InvoiceLineItem[]>; invoicePayments: Stripe.InvoicePayment[]; charges: Stripe.Charge[]; refunds: Stripe.Refund[]; disputes: Stripe.Dispute[]; events: Stripe.Event[] };
  /** What happens, in order: a company is set up (its key), an event reaches the app (some twice, some never), the daily reading runs at that moment, a company is deleted. */
  deliveries: readonly ({ company: string } | { event: string } | { daily: string } | { delete: string })[];
  units: readonly { unit: string; seenAt: string; afterHours: number; currency: string }[];
}
/** The same for every seed: ECB rates per EUR of each stored day of the window. */
export const RATES: Readonly<Record<string, Readonly<Record<string, string>>>>;
export const WINDOW: { from: string; to: string };
export interface Expected { rows: readonly (RevenueRow & { company: string })[]; values: Readonly<Record<string, number | null>> }
export function historyOf(seed: number): History;
export function expectedOf(history: History): Expected;
export const FAULTS: readonly string[];                          // names of planted faults
export function expectedWith(history: History, fault: string): Expected;
```

- **Independent**: import nothing from packages/server/src or packages/money/src. `expectedOf` works with whole-number fractions (`BigInt` numerator and denominator), and reaches the shares of M5 by another way than "floor, then largest remainder in a sort": for example, give out unit after unit to the line that is furthest behind its exact share. Say in a comment why both ways agree.
- **One window for all.** Histories share one database, so nothing of one may touch another: every history lies inside `WINDOW`, 1 June 2025 to 20 June 2026 (385 days, all in the past: the database refuses a payment ahead of its clock, and no person's id is 400 days old at any moment of it); `RATES` is one table for all seeds, with weekends without rates and one currency missing for 12 days, so that some values are null; every id (company, person, subscription, invoice, line, charge, refund, dispute, event) contains the seed.
- **A history** has 1 to 3 persons, 1 to 5 companies, 3 to 12 months of invoices, monthly or yearly, and by chance: seats changed in the middle, discounts, tax inclusive or exclusive, a customer's balance, a trial's invoice of 0, an invoice paid outside Stripe, more than ten lines, part and full refunds, refunds that are pending and then succeed or fail, refunds that fail after they succeeded, disputes lost and won, a company deleted (before or after a refund), a person with a company older than its unit, two currencies out of EUR, USD, SEK, JPY, KWD, invoices without a subscription. Every kind appears in at least 50 of 1,000 histories; a test counts them.
- **Deliveries**: events out of order (a refund before its invoice, a won dispute before the lost one), 10 % delivered twice, 10 % never delivered; the first invoice of a company arrives before its `{ company }` entry, as it does with Checkout, and one company in ten is set up five days late. An event that is never delivered stays in `stripe.events`, where the daily reading finds it.
- **Nothing is ever lost.** Whatever the deliveries do, the right rows are those of all of `stripe`: M9 makes them free of any order, the daily reading finds what the webhook missed, and the deletion of a company first reads its paid invoices (M15). So `expectedOf` needs the deliveries only to know who was deleted (`tenant_id` null, person kept). A company has no invoice after its deletion; a refund may come later. Daily readings stand at most 25 days apart (Stripe keeps events 30 days), and one is the last delivery.
- **Faults**: at least eight wrong arithmetics, each of which must differ from the right one in some history: tax not taken off, balance ignored, floor for every line, the last line gets the rest, a refund with tax, the refund's own day for the rate, a won dispute forgotten, a failed refund forgotten, 30.4 days for a month. TAB2S10b uses them to prove its comparison bites.

## Done when

- `node autobuild/steps/tab2-checks.mjs passed 12 tools/kpi/test/revenue-histories.test.ts` passes, with: every story of both lists answered as written; over 1,000 seeds no id appears twice, every date lies in `WINDOW`, and no history changes `RATES`; the same seed gives the same history, another seed another; 1,000 histories hold each kind at least 50 times; the rows of each invoice add up to `round(net × paid / total)`; each fault is found within 200 histories
- `node autobuild/steps/tab2-checks.mjs types tools/kpi/revenue-histories.ts tools/kpi/test/revenue-histories.test.ts` passes: every object is typed with the SDK's own types, without `as` and without `any`
- 1,000 histories with their answers are made in under 60 s (write the time in the report)
- the three phases exit 0; no full `pnpm verify` in this step (it adds only files under tools/kpi)
- the report has `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- The database, the stand-in, the product's code, the reading itself (TAB2S10b).
