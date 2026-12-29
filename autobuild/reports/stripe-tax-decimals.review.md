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

# Second look: the repairs made after the first review

Reviewer: another agent that did not see the work. Subject: commit `4f2a71f48` with the driver around it at `c7a8504c8`, and the text of `c7a8504c8`. Verdict: no MUST; the three code repairs hold; three SHOULD, all in the text.

What it ran: the three Stripe test files (247 of 247), 23 faults of its own planted one at a time in the driver, 20,000 random reversals and 20,000 random calculations (none threw, no refused reversal had posted), the arithmetic of STRIPE-DEC-8 in 200,000 random cases. What it only read: the callers in the whole repository, the fake, the live test, the SDK's types, the design of part 15, parts of T15U's spec. Not done: `pnpm verify`, the other tax test files, anything against Stripe.

Faults planted, 19 caught and 4 not:

- the currency guard of `encodeTaxReversal`: removed, only for an empty text, any letter case, also for a full reversal: each caught; a pattern without its end: not caught;
- later pages: calculation lines, only the taxable amounts, reversal lines from the second, from the third, only the tax from the third, `expand[]` left out, `starting_after` left out: each caught; reversal lines from the fourth on: not caught (the test has three); the sum of the lines not compared with the total when there are more pages: not caught;
- the currency of the calculation's answer: not checked, letter case ignored, missing accepted, checked only where the decimals differ, answered `unavailable`: each caught; `null` accepted: not caught;
- the currency read of the transaction: id not compared, lower-cased first, missing read as `usd`: each caught.

Callers: `encodeTaxReversal` is called once in the product, by the driver, which always gives the currency; the new read only by a partial reversal. No product code calls the provider yet. The live test reverses in full only, so no live check would use the new read.

| Finding | What | Done |
| --- | --- | --- |
| S1, should | the count of open questions named C18, which is answered | corrected: thirty-eight, C18 named as answered |
| S2, should | the remedy of STRIPE-DEC-8 is right, but fails if built as written (R(0) throws, the limit, the fake) | the finding now says all five things to build |
| S3, should | C15-1 did not say what happens to the invoice; T15U's spec is silent on `rejected` | C15-1 corrected; STRIPE-DEC-9 for T15U |
| N1 | two test gaps: `null` as currency, the total over several pages | both added |
| N2 | a request changed by its caller during the reads can throw | left, older than the repair; in STRIPE-DEC-9 |
| N3, N4, N6 | three sentences too absolute, or an example that may not occur (ISK) | corrected |
| N5, N7 | confirmations | nothing to do |
| N8 | C15-1 is close to the answered C15 | left; the summary says "part 15" |

No product code changed after this second look; only tests and text did.
