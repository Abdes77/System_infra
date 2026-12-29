STATUS: DONE

New files: `tools/kpi/revenue-histories.ts`, `tools/kpi/test/revenue-histories.test.ts`. Three lines were added at the end of `docs/DECISIONS.md`. No product code and no frozen file was changed.

## Done when

1. `node autobuild/steps/tab2-checks.mjs passed 12 tools/kpi/test/revenue-histories.test.ts` → `tab2-checks: 66 tests passed`, exit 0. Among them:
   - All 28 money stories and 12 window stories are answered as written. Each money story runs twice: once with a payment intent, once with a bare charge and the refunds and disputes in reverse order. No story was contradicted.
   - The sharing-out gives the same from a start 60 units lower as from 2 units lower, and holds to the wording of M5, over 2,000 random sets of weights (also below 0).
   - Over seeds 1 to 1,000: no id twice, the seed in every id, every date in `WINDOW` (see "Settled details" for the end of a period), `RATES` unchanged and frozen.
   - The same seed gives the same history, another seed another.
   - The rows of each invoice add up to `round(net × paid / total)`, worked out again in the test.
   - Each fault is found within 200 histories.
   - Every kind at least 50 times, read from the history itself. Histories out of 1,000:

   | Kind | Histories | Kind | Histories |
   | --- | --- | --- | --- |
   | monthly | 943 | two currencies | 586 |
   | yearly | 460 | a full refund | 542 |
   | seats changed in the middle | 858 | a part refund | 660 |
   | a discount | 940 | refund pending, then succeeded | 307 |
   | tax inclusive | 622 | refund pending, then failed | 228 |
   | tax exclusive | 817 | refund failed after it succeeded | 406 |
   | no tax | 397 | refund still pending | 218 |
   | the balance pays a part | 641 | refund canceled | 236 |
   | a total below 0 | 465 | refund arrives before its invoice | 423 |
   | a trial's invoice of 0 | 444 | dispute lost | 327 |
   | paid outside Stripe | 404 | dispute won | 389 |
   | paid outside Stripe in part | 266 | dispute without withdrawn funds | 151 |
   | more than ten lines | 379 | won dispute arrives before the lost one | 175 |
   | `total_excluding_tax` null | 857 | company deleted before a refund | 100 |
   | left open | 308 | company deleted after a refund | 273 |
   | no `paid_at` | 349 | company set up days after its first invoice | 109 |
   | invoice without a subscription | 290 | person with a company older than its unit | 442 |
   | a value of null | 78 | a value above 0 | 916 |

   Histories of 1,000 in which each of the 15 faults changes the rows or the values: tax not taken off 957, balance ignored 628, floor for every line 812, the last line gets the rest 759, a refund with tax 834, the refund's own day for the rate 856, a won dispute forgotten 383, a failed refund forgotten 518, 30.4 days for a month 884, money paid outside Stripe counted 533, only the ten lines the invoice carries 376, a pending refund counted 215, the day the period begins for the rate 998, a company older than the unit counted 424, every row rounded by itself 608.
2. `node autobuild/steps/tab2-checks.mjs types tools/kpi/revenue-histories.ts tools/kpi/test/revenue-histories.test.ts` → `the types of … hold`, exit 0. A search for the words `as` and `any` in both files finds them only in comments and test titles.
3. 1,000 histories with their answers were made in 1.9 s (limit 60 s; a test holds the limit). They hold about 16,100 invoices, 75,700 rows and 3,780 units.
4. The three phases: `node tools/verify.mjs --only typecheck` exit 0, `--only lint` exit 0, `--only check` exit 0 (`verify: ok in 74.9 s`). No full `pnpm verify` was run, as the brief says.
5. The lines `Rule 14:`, `Settled details:` and `For later steps:` are below.

Independent: the generator imports three things: the random source of `packages/ads-signals/test/random.ts`, the builders of `revenue-stories/shapes.ts`, and the SDK's types.

One fault of my own was found by the test and corrected: the last daily reading stood after the last arrival, not after the last event, so an event that never arrived could be lost.

Deviations:
- The SDK's types are imported by the path of `packages/server/node_modules/stripe`, not as `'stripe'`. The SDK is installed twice (with `@types/node` 22 for the root and 26 for `packages/server`), and tsc refuses to give an invoice of the one to the other. Another way would be to align the two versions, which is not this step's work.

Skipped: none.

Rule 14: nothing generic. The random source and the invoice builders of this repository were used; the fractions are a few lines and must not come from `@erp/money`, because this file judges it.

Settled details:
- The end of a paid period may lie after `WINDOW.to`: a year paid in September ends in the next. Everything that happens, and the last hour of every goal, lies inside.
- M11, a row with no day in common with the goal and no rate: here it counts 0. The rules leave it open, so a unit on which the two readings differ gets another currency or is left out; a test shows that no history turns on it.
- Ids of companies and persons are uuids that end on the seed in eight digits (`0190f310-0000-7000-8000-00004711c001`), because `platform.revenue_entries` stores uuids. Stripe's ids look like `in_h4711c1i3`. A seed has at most eight digits.
- `RATES` holds USD, SEK, JPY and KWD on all 275 weekdays; SEK is missing from 3 to 14 November 2025 (12 days, 10 of them weekdays). Nothing is paid on 1 June 2025, a Sunday before the first stored day.
- The event of a company's first invoice always arrives, before its `{ company }` entry; the tenth that never arrives is of the other events.
- Beyond the brief: open invoices (some paid in part), invoices with status `paid` and no `paid_at`, invoices partly paid outside Stripe, cards that fail for some days, disputes that are only a question, canceled refunds.

For later steps:
- Also exported: `worthOf(rows, unit, rates)` (the value of any stored rows), `shares`, `refundOf`, `disputeOf`, `invoicePaymentOf`, `type Paid`, and `OPEN_QUESTION`, which `expectedWith` accepts beside `FAULTS`.
- `Expected.rows[].company` is always the key of the company, also when it was deleted; the comparison must expect `tenant_id` null for a company with a `deletedAt`. The value of the unit of a deleted company is 0 (no row has that tenant any more), so read the values after the last delivery.
- `key` can be the tenant's id and `person` the user's id. The customer is on the invoice (`cus_h<seed>c<n>`); an advertising invoice has the same customer and `parent` null.
- The types of events: `invoice.paid`, `refund.created`, `refund.updated`, `refund.failed`, `charge.dispute.created`, `charge.dispute.funds_withdrawn`, `charge.dispute.funds_reinstated`, `charge.dispute.closed`. A failed refund has no `refund.updated` beside `refund.failed`. The object in an event is as it was at that moment, so code that takes the status from it instead of asking Stripe fails. An open invoice has no event.
- `{ event }` and `{ company }` carry no time; only `{ daily }` does. `stripe` is the state at the end, so an early reading must leave out events with a later `created`.
- A payment without an intent has `payment.type` `charge`, and `payment_intent` null on its charge, refunds and disputes (one in four).
- A test or tool outside `packages/server` that uses the builders of `shapes.ts` with the SDK's types (such as `tools/stripe-mock/test/revenue-objects.ts`) meets the same two copies of the SDK.
