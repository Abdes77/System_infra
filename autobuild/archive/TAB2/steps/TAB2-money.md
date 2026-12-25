# TAB2: the rules of "what a company paid"

These rules are the contract between the stories (TAB2S01a), the generator (TAB2S10a), the code (TAB2S05b to
TAB2S05e) and the money review (TAB2S10b). A rule that proves wrong is reported, never bent by one side alone. No
agent edits this file (the gate undoes it): a review that changes a rule writes `Rule changed: M<n> …` in its report.

## The row

`RevenueRow { source, sourceId, line, invoice, subscription, amountMinor, currency, paidAt, periodFrom, periodTo }`
in table `platform.revenue_entries`, key (source, sourceId, line). `source` is `invoice`, `refund`,
`refund_failed`, `dispute` or `dispute_won`; `sourceId` is the id of the Stripe invoice, refund or dispute; `line` is the id of the invoice line;
`currency` is upper case; times are ISO in UTC. The amount is a signed whole number of Stripe's smallest unit of the currency, without tax. A
row whose amount would be 0 is not written. A row is written once and never changed; writing it again changes nothing.

## What an invoice gives

- **M1** Only an invoice with status `paid`, whose `parent.type` is `subscription_details` and whose subscription is
  known to `auth.subscription`. Any other invoice (advertising budgets, by hand) is no subscription revenue.
- **M2** `total` is the invoice's `total`. `net` is `total_excluding_tax`, or, when that is null, `total` minus the
  sum of `total_taxes[].amount`. `paid` is `amount_paid` minus `amount_paid_off_stripe` (absent: 0). When `total` or
  `paid` is not above 0 there is no row: a trial's invoice, a credit, an invoice paid outside Stripe. An invoice the
  customer's balance or a credit paid in part counts only what was paid.
- **M3** The money without tax: `N = round(net × paid / total)`.
- **M4** The weight of a line: `amount − Σ discount_amounts[].amount − Σ taxes[].amount where tax_behavior is
  'inclusive'`. It can be negative (unused time after a change of seats). `W` is the sum of all weights. When `W` is 0
  the whole `N` goes to the first line.
- **M5** The rows: `N` is shared out in proportion to the weights so that the rows add up to exactly `N`: each line
  first gets `floor(N × weight / W)` (towards minus infinity), and what is left goes, one unit each, to the lines with
  the largest remainders, the earlier line first when two are equal.
- **M6** `paidAt` is `status_transitions.paid_at`, or `created` when that is null. The period is the line's own
  `period.start` and `period.end`. All lines count, also those beyond the first ten an invoice object carries.

## What a refund or a dispute takes back

- **M7** A refund with status `succeeded` or `failed`, or the amount of a dispute whose funds were withdrawn, is an
  amount `R` of the charge that paid the invoice, tax included. The money without tax is `round(R × net / total)`; it is shared out
  over the same weights as in M5 and written negative (so the row of a
  negative line is positive). A refund that failed gets a second set of rows, `refund_failed`, with the same numbers and
  the other sign, and so does a dispute whose funds came back (`dispute_won`). A refund that is `pending` or needs an
  action gives no row yet, one that was `canceled` never. Several refunds of one charge are worked out one by one, so parts of a sum may differ from the
  whole by one unit; that is accepted.
- **M8** These rows carry the period of their line **and the `paidAt` of the invoice**: they take money back for the
  same days at the same rate, so a full refund leaves exactly 0.
- **M9** A row depends on Stripe's objects alone, never on the rows stored already or on the order of events.
- A refund or dispute of a charge that paid no known invoice gives no row. The rows of the invoice are put first, so a
  refund always finds them.

## What counts for a unit

- **M10** Days are UTC days. The goal's days are `D0 … D0 + H − 1`: `D0` is the day of the unit's `seenAt`, `H` is
  `floor(afterHours / 24)`. The period's days run from the day of `periodFrom` up to, but without, the day of
  `periodTo`, and are at least one. A row counts `amount × (days in both) / (days of the period)`. So of an amount
  paid for a year, with a goal of 60 days, 60 of 365 days count when the year begins on `D0`.
- **M11** The part is turned into the goal's currency at the ECB rate of the day of `paidAt`. A row is in Stripe's
  smallest unit of its currency (`stripeDigits`: no decimals for BIF, CLP, DJF, GNF, JPY, KMF, KRW, MGA, PYG, RWF,
  VND, VUV, XAF, XOF and XPF, three for BHD, JOD, KWD, OMR and TND, two for every other, HUF, ISK and UGX included);
  the value is in the platform's minor unit of the goal's currency (`currencyDigits`); a row in the goal's own
  currency is turned from the one unit to the other too, without a rate. Fractions stay exact; the sum over all rows is rounded once, at the end.
  The rates are those of the latest stored day not after it; when the currency is not among them, or that day is more
  than 7 days older, the value is null (asked again later).
- **M12** The value is never below 0. No row at all: 0.
- **M13** For a person (`user:<id>`) the rows with that user whose `signedUpAt` is at or after the unit's `seenAt`:
  companies the person had before do not count. For a company (a tenant id) the rows of that tenant.

`round` is to the nearest whole number, a half away from zero (`roundHalfAway` of `@erp/money`, in `BigInt`).

## Who a row belongs to

- **M14** The database decides it when the row is written: the tenant of the subscription in `auth.subscription`, and
  `user_id` and `created_at` of that tenant's oldest signup (`signed_up_at`). A refund or dispute takes all three from
  **any** stored row of its invoice when there is one (its own line may have none), so it still finds its person after the
  company was deleted; the tenant is then left out when it is gone.
- **M15** Before a tenant is deleted, its paid invoices that have no row yet are read from Stripe once more. When it is
  deleted its rows stay, with `tenant_id` null: the person's revenue still counts. 400 days
  after `paid_at` the `user_id` becomes null too.

## Stripe's fields

The pinned version is API `2026-11-18.endive` (SDK stripe 23.2.0). These are all the fields this track uses; amounts are
whole minor units, times are seconds since 1970, lists are `{ data, has_more }`. To look something else up, search the
SDK's types and never read them whole: `grep -nE '^    <field>\??:' -B3 packages/server/node_modules/stripe/esm/resources/<Name>.d.ts`.

| Object (file) | Fields |
| --- | --- |
| Invoice (`Invoices`) | `id`, `status` (`draft`, `open`, `paid`, `uncollectible`, `void`), `currency` (lower case), `created`, `customer`, `parent: { type: 'subscription_details' \| …, subscription_details: { subscription, metadata } \| null } \| null`, `subtotal`, `total` (after discounts and taxes), `total_excluding_tax` (or null), `total_taxes: [{ amount, tax_behavior: 'exclusive' \| 'inclusive', … }]` or null, `total_discount_amounts`, `amount_due`, `amount_paid`, `amount_remaining`, `amount_paid_off_stripe?`, `starting_balance`, `ending_balance`, `status_transitions: { paid_at, finalized_at, … }`, `lines` (the first ten) |
| Line (`InvoiceLineItems`) | `id`, `amount`, `subtotal`, `currency`, `discount_amounts: [{ amount, discount }]` or null, `taxes: [{ amount, tax_behavior, taxable_amount, … }]` or null, `period: { start, end }`, `parent: { type, subscription_item_details?, invoice_item_details? }`, `quantity` |
| InvoicePayment (`InvoicePayments`) | `id`, `invoice`, `amount_paid`, `currency`, `status` (`open`, `paid`, `canceled`), `is_default`, `payment: { type: 'payment_intent' \| 'charge' \| …, payment_intent?, charge? }`. **A charge no longer names its invoice: this joins them.** |
| Charge (`Charges`) | `id`, `amount`, `amount_refunded`, `refunded`, `disputed`, `currency`, `payment_intent`, `created`, `status` |
| Refund (`Refunds`) | `id`, `amount` (tax included), `charge`, `payment_intent`, `currency`, `created`, `status` (`pending`, `requires_action`, `succeeded`, `failed`, `canceled`) |
| Dispute (`Disputes`) | `id`, `amount`, `charge`, `payment_intent`, `currency`, `created`, `status`, `balance_transactions: [{ amount, … }]` (below 0: withdrawn, above 0: given back) |
| Event (`Events`) | `id`, `type`, `created`, `data: { object }`, written in the API version of the account or endpoint, so only ids are taken from it |
