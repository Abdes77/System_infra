# TADSS07c · The table of the platforms' fees, and spending by country

- Mark: needs `main` and TADSS07b (its types). Contract section 11 is the specification of this step: read it first.
- Requirements: Q41.1164, Q41.1173. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1164 Q41.1173`

## Outcome

One dated table says what a platform bills on top of the ads, for bindings and core alike; pure functions work out what must be held back and
what a day's spending by country costs us.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/steps/TADSS07b.md, `CountrySpendRow`; packages/server/src/advertising/limits/money.ts (rounding), core/clock.ts
- `git show origin/claude/final-build-tadt2:autobuild/steps/TADT2S02b.md` (the shape of the first wire that reads by country)

## Owns

- packages/server/src/advertising/platform-fees/{rates,fees,by-country}.ts
- packages/server/test/advertising/platform-fees/{rates,fees,by-country}.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `rates.ts`, data only: `PLATFORM_FEES: readonly PlatformFeeRate[]`, a row
  `{ platform, kind: 'country' | 'address', place, ratePpm, from: string | null, until: string | null, source, read, confirmed, reserveOnly?: true }`.
  `ratePpm`: parts in a million, a whole number (5 % is 50,000; 2.25 % is 22,500; 4.712 % is 47,120). `from`, `until`: days, both included; null: open.
  `place`: ISO 3166-1 alpha-2, for `address` ISO 3166-2 (`US-WA`), `*` for "any". Rows of one platform and place never overlap (test).
- **The rows, read on 25 December 2026** (read each page again; a changed number wins and is said in the report):
  - Google, by country shown (support.google.com/google-ads/answer/9750227): AT 5 %, GB 2 %, ES 3 %; FR 2 % until 2026-12-31, then 3 %; IT 2.5 % until
    2026-12-31, then 3 %; TR 4.5 % until 2026-12-31, then 2.25 %. India and Canada ended: no rows.
  - Meta, by country shown (facebook.com/business/help/1238737454289085, read by two tracks and the chain session; the page gives a plain fetch
    no text): AT 5 %, FR 3 %, IT 3 %, ES 3 %, GB 2 %; TR 5 % until 2026-12-31, then 2.5 %.
  - TikTok, by our address (ads.tiktok.com/help/article/united-states-sales-tax): US-NM up to 9.44 %, US-WV up to 7 %, US-HI up to 4.712 %; US-WA without a
    number there: 10.70 %, the highest combined rate of the state's list (dor.wa.gov, local rates of quarter 4 of 2026), `confirmed: false`.
  - Microsoft, by our address (learn.microsoft.com, InsertionOrder: "you may need to account for taxes"): US-WA, US-HI as TikTok's; US-AK 10.70 %, the dearest
    here because no page gave its own; all `confirmed: false`.
  - LinkedIn: no page names a fee, and its terms make the advertiser pay "all applicable taxes, government charges" (linkedin.com/legal/sas-terms). One row
    `*`, 5 %, `confirmed: false`, `reserveOnly: true`: held back out of caution (orders 534, 545), never recorded as a cost.
  - A platform without a row **throws**: "nobody looked" is never 0. Amazon is not built and throws.
- `fees.ts`, pure, every function with the day as an argument:
  - `dearestRatePpm(platform, day)`: the highest rate that holds on `day` **or on one of the 35 days after it**, `reserveOnly` rows counted, whatever a plan names.
  - `mostWithFee(leftMinor, ratePpm)`: left × 1,000,000 ÷ (1,000,000 + rate), rounded down, `BigInt` inside. 10,000 at 50,000 is 9,523.
  - `platformFeeOn(spendMinor, ratePpm)`, rounded up; `rateFor(platform, place | null, day)` for the cost: for kind `country` a named country without a row is 0; null (unknown)
    is the dearest of the day without `reserveOnly` rows. For kind `address` the place is that of our company, and 0 is only for a state of the United States (`US-…`) that the page read does not name: every other place, and `US` without a state, is unknown, at the dearest rate.
  - `ourPlace(): Promise<string | null>` with `registerOurPlace(read)`: null until TADM's company data is there, and null counts as the dearest.
- `by-country.ts`: `splitByCountry(rows, { accountMinor, unassignedMinor })` for one account and day → `{ countries: { country, spendMinor }[], unassignedMinor, differs }`.
  Rows with `known: false` or without a country are unassigned. Unassigned is the **higher** of (what the binding gave as unassigned plus the unknown rows) and
  (the account's figure less the known rows): the two overlap and are never added. Known rows together above the account's figure: `differs`,
  nothing is taken off. The core works this out; a binding's own sum is not trusted, and **this is the one `splitByCountry`**: TADF2's is never imported and goes when ours is in `main`.
- A binding imports these functions and writes no rate of its own. The guard "United States only" is not touched.

**The customer pays the country fees (30 December 2026)** (it wins over the lines above; contract section 11, rules CF1 to CF12):

- `by-country.ts` also has `customerFees(platform, day, split, bookedMinor)`, pure → `{ country, spendMinor, ratePpm, feeMinor }[]`, with an optional last argument `atMostPpm` (by country: the rate a customer was charged with before; the lower one holds, CF7): the rows of rule CF4 with the rounding of CF5. `[]` when `differs`, or when the known rows together are more than `bookedMinor`. A row whose fee rounds to 0 is in it; a country without a rate is not. Kind `address` and `reserveOnly` never.
- `countryRates(platform, day)` → `{ country, ratePpm, until }[]`, the confirmed rows of kind `country` that hold on `day`, for what a customer is shown before its yes.
- `rates.ts` is unchanged. `fees.ts` still rounds up: it is our cost; nobody uses it for a customer.

## Done when

- **what a customer may be charged**: Austria 5 %, 0.19 served: 0 (floor of 0.95 of the smallest unit), our cost 1; 95.23 served: 4.76; two countries rounded each for itself; `known: false`, unassigned, a country without a rate, a rate `confirmed: false`, LinkedIn, TikTok and Microsoft: nothing; rows together above what was booked: `[]`; over 10,000 generated days `feeMinor × 1,000,000` is never above `spendMinor × ratePpm`, and never above our cost for the same row; both sides of New Year in France, Italy and Turkey
- `rates.test.ts`: no overlap, every row with source and day read, a platform left out throws; 31 December 2026 and 1 January 2027 for FR, IT and TR at both
- `rateFor` at TikTok and Microsoft: `US-TX` 0, `US-WA` its rate, `CY`, `DE`, `US` and null the dearest, said to be unknown; LinkedIn's 5 % is in `dearestRatePpm` and never in a cost
- `fees.test.ts`: 100.00 at 5 % is 95.23; 0, 1 and 2^53-1 minor units; for 10,000 generated amounts and all rates of the table
  `mostWithFee(x) + platformFeeOn(mostWithFee(x))` is never above x; the dearest of a day whose dearer rate begins 35 and 36 days later
- `by-country.test.ts`: all rows unknown; the difference to the account's figure; both at once are not counted twice; **rows that add up to more than the account's figure never lower it**; **an unknown country is unassigned**, never dropped and never spread over the known ones; no row
- one attack case of your own (contract section 4) in group `lying-platform`: a platform that names only cheap countries for a part of the spending
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/platform-fees` passes
- `node autobuild/steps/phases.mjs` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS07c` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- Taking the reserve off (TADSS13b), the table of the days (TADSS04b), reading and recording (TADSS22d), exposure (TADSS15c).

## Review

By an agent that did not see the work, on Fable at high effort. Read the pages of Google and TikTok yourself; then find a day, a country or a
rounding for which less is held back than the platform may bill. A reviewer does not run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: the rates of the platforms, what is held back and the split by country (money). The review report has the line `Review model:`. Only when it ran on
Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS07c | second look at the rates of the platforms, what is held back and the split by country (money) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS07c'` |
```
