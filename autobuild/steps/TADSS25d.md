# TADSS25d · The country fees, shown before the yes and afterwards

- Mark: needs TADSS22e, 22f, 25c, 26a. Contract section 11, CF10, CF11 and CF13 to CF15, is the rule.
- Requirements: Q41.1185, Q41.1186. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1185 Q41.1186`

## Outcome

A customer reads which country fees it would pay before it says yes, and afterwards finds each as a line of its own with its rate; staff see what the customer paid and what stayed with us.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it), sections 9, 11 and 16
- packages/api-contract/src/schemas/advertising.ts; packages/api-contract-admin/src/advertising/schemas.ts; both tests
- packages/server/src/advertising/report/report.ts, limits/budget.ts (`quoteBudget`), platform-fees/{by-country,summary,customer}.ts; packages/server/src/procedures/advertising/core.ts; packages/server-admin/src/procedures/advertising/tenant.ts

## Owns

- the two schema files and their tests (added members alone); the four files above that fill them; packages/server/src/advertising/platform-fees/shown.ts (new)
- packages/server/test/advertising/country-fees-shown.test.ts; added cases in report/report.test.ts and packages/server-admin/test/advertising/tenant.test.ts

## Do not change

- Any member that exists, its type or its meaning: `spendMinor`, `feeMinor`, `total` and every sum stay without the country fee. This is a published form (contract section 16): TADU1, TADU2 and TADV build on it.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- **`budget.quote` and `budget.get`** get `countryFees: { acceptedAt: instant | null, rates: { platform, country, percent, until: day | null }[], atMostMinor, currency } | null`.
  - `null`: the terms have no such sentence (`TERMS_COUNTRY_FEES` null). Nobody is charged and nothing is to be shown.
  - `acceptedAt` null: not accepted. The person is shown what would hold, and that it holds from the day after the yes, in the account's time zone. Else the instant of the acceptance.
  - `rates`: `countryRates` (07c) of today for the platforms the workspace may use with a managed account, sorted by platform and country; a rate that ends has its last day, and the one that follows is a row of its own when it begins within 35 days.
  - `atMostMinor`: the most that can go of the managed part of the budget, at the dearest of these rates: `ceil(budget × ppm × (10,000 + bp) ÷ (1,000,000 × (10,000 + bp) + ppm × 10,000))`, `bp` our percentage with `ads` (what comes back is used again) and 0 with `all`. 0 without rates. **No amount of the quote changes**: the text for the screen is "out of your budget, not on top".
  - One member more, `ourPercentOn: 'ads' | 'all'` (CF13): what this workspace accepted (`percent_on_all_at` null is `ads`); while it has not accepted, the value of today. The text for `ads`: "our fee is not taken on it".
- **`results`** gets `countryFees: { rows: { platform, country, percent, spendMinor, feeMinor, currency }[] } | null`, for the days asked: from `ads_platform_fee_days` where `customer_minor` is set and `spend_minor` is above 0 (a country that is gone keeps its rate in a row of 0, CF7, and is no line), `feeMinor` is what was really taken; added up per platform, country, rate and currency; two rates of one country are two rows. `null` when nothing of these days was the customer's. `adsReport` fills it, so that the public report (TADV) and `results` show the same. It is in no row, no `total` and no cost per lead.
  - Beside `rows` stands `ourFeeBack: { amountMinor, currency } | null`: the rows `fee_back` of these days (by their `day`), less their own `absorbed`: "our percentage on country fees, back in your advertising money". It may be below 0 when a country fee fell; null with `all` and without rows. `feeMinor` of the report is our percentage of the ads and does not change; with `all` it is not all we took, and `ourPercentOn`, which stands here too, says so.
- **Staff**, `tenant.get`, each month: `platformFeeCustomerMinor` and `platformFeeOwnMinor`, null as `platformFeeMinor` is; together they are `platformFeeMinor`. Staff also get `countryFees` with `acceptedAt`: null says that the switch is off. Each month also has `ourFeeBackMinor`, the sum of the rows `fee_back` less their own `absorbed`, by `day`, and by the time of booking where a row has none (a refund, a dispute): what we gave up of our percentage. The money page of TADY shows each row by its name, with charge, country and day.
- A country is its code of two letters; its name is the screen's. No tenant gets `platformFee…`, the reserve, the part that is ours or a country with `known` false.
- **No screen here** (contract section 9). The report names under `Published form:` the files and members, which the orchestrator passes on: TADU1 (before the yes, and in the results), TADU2 (both sums), TADV, TADA, TADO (order 1103 told them that it comes).

## Done when

- with the constant as it is: `countryFees` null in all four answers, and every other byte of them as before this step
- with a seam that makes the terms hold the sentence: not accepted, accepted today, accepted last month: `acceptedAt`, rates and `atMostMinor`; 1,000.00 with Austria among the countries: at most 47.92 with our 15 % on the ads only, 47.62 with `all`; a workspace with connected accounts alone: no rates and 0; France on 20 December 2026: 2 % until the 31st and 3 % after it at Google; every total of the quote is the same with and without
- a month with Austria and Spain, a change of rate at New Year and a correction downwards: the rows of `results` add up to the ledger's rows `country_fee` less their own `absorbed`, to the last minor unit, also on a day where the money covered only a part; the spending, our fee and `total` are the same as without; a customer that did not accept: null, although staff see the fee
- **our percentage**: the same month with `ads`: `ourFeeBack` adds up to the ledger's rows `fee_back` of these days; a correction downwards alone: below 0; with `all`: null and `ourPercentOn` `all`; accepted under `ads` and the value of today `all`: `ads` is shown; a dispute: in the staff's month, in no `results`
- staff: the two parts add up for a month with an unassigned part and one absorbed; a month that is not known: null, never 0
- the answers to a tenant hold no `platformFee`, searched in the whole JSON; another tenant's lines: never
- `pnpm check:contract` passes, or the baseline is recorded as docs/HOWTO.md says
- `node autobuild/steps/tads-checks.mjs tests packages/api-contract/test/advertising-schemas.test.ts packages/api-contract-admin/test/advertising-schemas.test.ts packages/server/test/advertising/country-fees-shown.test.ts packages/server/test/advertising/report packages/server-admin/test/advertising/tenant.test.ts` passes, and so do the other commands of the plan for this step
- `node autobuild/steps/phases.mjs` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS25d` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`, `Provides:` and `Published form:`

## Out of scope

- The sentence itself, the screens (TADU1, TADU2), the public report's page (TADV).

## Review

By an agent that did not see the work, on Opus at high effort. Find a sum that holds the country fee and does not say so, a customer who reads what is ours, and a workspace that is told it pays what it does not. A reviewer does not run the full `pnpm verify` (contract section 1).
