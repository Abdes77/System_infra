# Independent review: the decimals of Stripe's amounts in the Stripe Tax driver

Reviewer: an agent that did not see the work. Read: `d156b873f..fc72023b8`, 24 December 2026. Verdict: no MUST.
A first review was stopped before it reported, because the driver changed under it to the table shared with TUI08.

What it ran: the two decimals test files and `tax-provider-stripe.test.ts` (243 passed), 26 mutations of the driver one at a time, a probe with amounts at the edge of the safe integers and 3 million random HUF amounts against exact arithmetic, and a comparison of the table with the saved pages of all 45 account countries. What it only read: the other tax test files, the live tests, the SDK's types, billing, credits, the admin app, the stand-in for Stripe, the documents. It did not run `pnpm verify`, and nothing was tried against Stripe.

What it confirmed: nine crossings, all converted; the table right in every currency; no existing test weakened (one more read is counted, and the currency is passed); every refusal of the right kind; the shared file and its test byte for byte as in `20f7fd2f8`; the line numbers of STRIPE-DEC-1 to 6.

| Finding | What | Done |
| --- | --- | --- |
| S1, should | `encodeTaxReversal` sent unconverted amounts when its currency was left out | it throws now; test added |
| S2, should | no test held the conversion of lines on later pages (mutations 18 and 25 survived) | two tests added; both mutations were run again and fail now |
| N1 | the currency of Stripe's answer was not looked at | another currency is `unreadable_answer`; test added |
| N2 | a partial reversal converts all lines of the transaction, also those not asked for | left: stricter than needed, and cannot happen for transactions made from our own calculations |
| N3 | the fake driver does not show these refusals | written into DECISIONS and ARCHITECTURE |
| N4 | 31 currencies on no list of Stripe pass as two-decimal | written into DECISIONS; the driver's header corrected |
| N5 | many small partial reversals can round to more tax than the line had | left: older than this change and the same in every currency; reported to the chain session |
| N6 to N9 | four sentences of the documents were not exact | corrected |
| N10 | the shared functions take any text as a two-decimal currency | left: agreed in order 233; S1 closes the case that mattered here |
| N11, N12 | two facts missing in STRIPE-DEC-1 | added |
| N13 | the stand-in for Stripe divides every amount by 100 | STRIPE-DEC-7 |

Mutations 19 and 22 also survived and change nothing that can be seen: a line or a total with a part of a unit needs a breakdown entry with one, which is refused.

The repairs after the review were not read by a second reviewer.
