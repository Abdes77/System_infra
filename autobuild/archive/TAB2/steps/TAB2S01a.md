# TAB2S01a · Stories first: what each company paid, worked out by hand

## Outcome

28 stories of invoices, refunds and disputes and 12 stories of "what counts for a unit" exist as data, each with the right answer worked out by hand from the rules. The code that is built after this step is judged by them and may not change them. The person who works out the numbers is not the one who writes the code: that is the point of this step, so work the numbers out on paper (in the comments), never with a program that implements the rules.

This step needs nothing of the tracks TAB1 and TAB7: it runs on `main` as it is.

## Read

- autobuild/steps/TAB2-common.md, autobuild/steps/TAB2-money.md (the rules M1 to M15 and Stripe's fields; the whole specification)
- tools/stripe-mock/fixtures/invoice.paid.json (the shape of an invoice as the stand-in keeps it)
- packages/money/src/{convert,rates}.ts (`roundHalfAway`, how a rate is written)

## Owns

- packages/server/test/billing/revenue-stories/{shapes,invoices,windows}.ts and packages/server/test/billing/revenue-stories.test.ts (all new)

## Interfaces

```ts
// shapes.ts: small builders that give full Stripe objects, typed with the SDK's own types
export function invoiceOf(input: { id: string; subscription: string | null; currency: string; lines: LineInput[]; total: number; net: number | null; taxes?: number[]; paid: number; paidOffStripe?: number; paidAt: string; status?: string }): Stripe.Invoice;
export interface MoneyStory {
  id: string;                      // 'MS01' … 'MS28'
  title: string;
  invoice: Stripe.Invoice; lines: Stripe.InvoiceLineItem[];     // every line, also beyond the first ten
  returns: readonly { source: 'refund' | 'refund_failed' | 'dispute' | 'dispute_won'; id: string; amount: number }[];
  rows: readonly RevenueRow[];     // the right rows, in any order; RevenueRow as in TAB2-money.md, declared here
}
export interface WindowStory {
  id: string;                      // 'WS01' … 'WS12'
  title: string;
  unit: { unit: string; seenAt: string }; afterHours: number; currency: string;
  rows: readonly (RevenueRow & { tenantId: string | null; userId: string | null; signedUpAt: string | null })[];
  rates: Readonly<Record<string, Readonly<Record<string, string>>>>;   // day → currency → units per EUR, as fx_rates_on gives them
  value: number | null;
}
export const MONEY_STORIES: readonly MoneyStory[]; export const WINDOW_STORIES: readonly WindowStory[];
```

`RevenueRow` is declared once here, as a type; TAB2S05b declares the product's own and a type test keeps them equal. The gate checks the types of these files (`tab2-checks.mjs types`): a Stripe field that does not exist fails there.

**The 28 money stories** hold at least: one line, no tax; several lines with exclusive tax; one with inclusive tax; a discount on one line and one on the whole invoice (it arrives in each line's `discount_amounts`); a price of a year; seats added in the middle (a negative line for unused time and a positive one); seats removed (the credit lowers the next invoice); a customer's balance that pays a part; a balance that pays all; a trial's invoice of 0; a negative total; paid outside Stripe; an invoice without a subscription; `total_excluding_tax` null; twelve lines; **three lines whose shares leave 1 and 2 units over** (who gets them, and a tie between equal remainders); a negative line that takes part in the sharing-out; JPY (no decimals) and KWD (three); a full refund; a part refund with tax; two part refunds; a refund whose shares leave a unit over; a dispute lost; a dispute won back; a part refund and then a dispute of the rest; **a refund that failed** (two sets of rows that cancel out); a refund still `pending` (no row); **a refund of an invoice with a negative line** (its row is positive).

**The 12 window stories** hold at least: a month wholly inside; a year with a goal of 60 days (60 of 365); a period that began before `seenAt`; one that begins after the goal's end; a leap day inside; 74 days (60 plus a trial of 14); two companies of one person, one older than the unit (M13); a company unit; two currencies at two rates of two days; a pair that needs a cross rate (USD to SEK); no rate (null); a rate 8 days old (null) and 7 days old (counts); a full refund that leaves 0.

- Every story has a comment with the working: `N`, the shares before rounding, who got the units left over. A reader must be able to check it with a pocket calculator.
- Every payment date lies in the past, between 1 June 2025 and 20 June 2026: the database refuses one ahead of its clock.
- Use sums that show a wrong rounding: never only round numbers. No two stories test the same thing with other digits.
- `revenue-stories.test.ts` checks the stories themselves, without the rules' arithmetic: ids unique and complete; the header of each invoice agrees with its lines (the weights add up to `net` unless the story says why not); the rows of the invoice add up to a sum that is written in the story as a literal `sum`; no row with the amount 0; the rows of every return add up to a sum with the sign of its source and have the period and `paidAt` of the invoice; all numbers whole; the story files import only the SDK's types.

## Done when

- `node autobuild/steps/tab2-checks.mjs passed 5 packages/server/test/billing/revenue-stories.test.ts` and `node autobuild/steps/tab2-checks.mjs types packages/server/test/billing/revenue-stories/shapes.ts packages/server/test/billing/revenue-stories/invoices.ts packages/server/test/billing/revenue-stories/windows.ts packages/server/test/billing/revenue-stories.test.ts` pass
- both lists cover the cases above; the report has a table: story, what it is about, the answer
- the three phases exit 0 (`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`)
- the report has `Rule 14:`, `Settled details:`, `For later steps:` and `Rules unclear:` (each point where the rules file left you two readings, and the one you took; or "none")

No full `pnpm verify` in this step: it adds tests only, and the next step's run covers them.

## For the reviewer

Work every answer out again yourself, from the rules, without looking at the comment first; then compare. A story whose answer you cannot reach is a fault of the story or of the rule: say which. Look for a rule that no story would catch if the code broke it, and add that story. After this step the files are frozen.

## Out of scope

- Any product code; the generator (TAB2S10a); stories of units and totals (a later step).
