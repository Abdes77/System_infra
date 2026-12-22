# TADSS25b · The report

- Mark: free. It touches nothing of TADK (`@erp/ads`) or TADH (`advertising/transport/`, feature keys `advertising.*`, migrations
  4100 and 4101), copies and guesses nothing of them, and leaves `main` of 22 December 2026 green on its own.
- Beside: TADSS10a, TADSS15a, TADSS19b.
- Requirements: Q41.1186. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1186`

## Outcome

One function answers what advertising cost and brought, for tenant and staff alike, and every view of it adds up to what the
platforms charged.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- docs/design/part-41.md: A21 (`grep -n "A21" docs/design/part-41.md`)
- packages/api-contract/src/schemas/advertising.ts (`AdvertisingReportRow`)
- packages/server/src/advertising/limits/{money,months,funds}.ts, sync/figures-store.ts, funds-port.ts
- packages/money/src/convert.ts (`roundHalfAway`)

## Owns

- packages/server/src/advertising/report/{report,math,outcomes,figures}.ts
- packages/server/test/advertising/report/{report,math}.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `adsReport(db, { from, to, by })` → `{ rows, figuresThrough, leadsFrom }`; `figuresOf(db, { accountIds?, level, from, to })` for
  later tracks; `registerOutcomeFigures(provider)` as Q41.1186.
- `by: 'platform'` and `'day'` use level `campaign`; where the account's own figure of a day is higher (TikTok: campaigns nobody can
  list), the difference counts under the platform and day. `by: 'ad'` uses level `ad`; per account and day what the ads do not
  explain goes into one row `other:<platform>`; when the ads of a day add up to more than its campaigns (read at different moments),
  that day's ads are left out and the whole day goes to `other`. So every view has the same total, and no row is negative.
- `figuresThrough` is the earliest over the accounts in the report, null without a reading; days after it are shown as they are and
  never guessed.
- `feeMinor`: `summary().feeBp` of the port on managed accounts, `roundHalfAway(spend × bp, 10,000)` per row; no port: 0. The sum of
  the rows' fees may differ from the fee of the sum: the test names the rule used and the report shows rows.
- Currencies are never added; a converted total exists only with rates of `ads_months`. Platform leads are rounded for display (half
  away), the row keeps its fraction. Costs are null when the divisor is 0.
- Labels: the platform's key, the day, the ad's first headline or name from `ads_objects.data`; at most 200 characters; never a
  platform's message.

## Done when

- `math.test.ts`: tables of amounts, zero divisors, JPY and KWD, a negative or unsafe input refused
- `report.test.ts`: 3 accounts, 2 currencies, 60 days generated (seeded): every view adds up to the campaign or account figures to
  the last minor unit; a connected account has no fee; with and without a provider, a port and rates; 400 days; tenant B gets
  nothing
- `free` passes
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/report` passes, and so do the other commands of the
  plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  last, **builder only**, `node autobuild/steps/tads-checks.mjs save TADSS25b` (the full `pnpm verify`; contract section 1) ends
  with exit 0 and the report has its line `Verify: exit 0 in <s> s`; the report has the lines `Rule 14:`, `Provides:`

## Out of scope

- The procedure `results` (TADSS25c); the monthly notification (TADSS27).

## Review

By an agent that did not see the work, on Opus at high effort. Add up by hand one case per view from the rows in the database. A
reviewer does not run the full `pnpm verify` (contract section 1).
